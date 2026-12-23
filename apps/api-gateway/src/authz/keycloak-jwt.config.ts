import * as dotenv from 'dotenv';
import { CommonConstants } from '@credebl/common/common.constant';
import { Logger, UnauthorizedException } from '@nestjs/common';
import { SecretOrKeyProvider } from 'passport-jwt';
import { decode } from 'jsonwebtoken';
import { passportJwtSecret } from 'jwks-rsa';

dotenv.config();

export interface JwtVerificationConfig {
  issuers: string[];
  audience: string[];
}

const trimTrailingSlashes = (value: string): string => {
  let end = value.length;
  while (0 < end && '/' === value[end - 1]) {
    end -= 1;
  }
  return value.slice(0, end);
};

function parseList(value?: string): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const unique = (values: (string | undefined)[]): string[] => [...new Set(values.filter(Boolean) as string[])];

const validateIssuer = (value: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('JWT verification is not configured: trusted issuer must be an absolute http(s) URL');
  }

  // Allow http for existing internal/docker deployments (e.g. http://keycloak:8080).
  // Keep structural validation strict so an untrusted value can't be smuggled in.
  if (
    !('https:' === parsed.protocol || 'http:' === parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    /[?#\s]/.test(value)
  ) {
    throw new Error('JWT verification is not configured: trusted issuer must be a valid http(s) issuer URL');
  }

  return trimTrailingSlashes(value);
};

const validateJwksUri = (value: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('JWT verification is not configured: KEYCLOAK_JWKS_URI must be an absolute http(s) URL');
  }
  if ('http:' !== parsed.protocol && 'https:' !== parsed.protocol) {
    throw new Error('JWT verification is not configured: KEYCLOAK_JWKS_URI must use http or https');
  }
  return trimTrailingSlashes(value);
};

const getTrustedIssuers = (env: NodeJS.ProcessEnv = process.env): string[] => {
  const configured = parseList(env.JWT_TRUSTED_ISSUERS);
  if (0 < configured.length) {
    return [...new Set(configured.map(validateIssuer))];
  }

  // Backward compatibility for the local split-issuer fix (unreleased) and
  // existing deployments that only set KEYCLOAK_DOMAIN/KEYCLOAK_REALM.
  const legacyIssuer = env.KEYCLOAK_ISSUER?.trim();
  if (legacyIssuer) {
    return [validateIssuer(legacyIssuer)];
  }

  const domain = env.KEYCLOAK_DOMAIN?.trim();
  const realm = env.KEYCLOAK_REALM?.trim();
  if (domain && realm) {
    return [validateIssuer(`${trimTrailingSlashes(domain)}/realms/${realm}`)];
  }

  throw new Error(
    'JWT verification is not configured: set JWT_TRUSTED_ISSUERS, or KEYCLOAK_ISSUER, or both KEYCLOAK_DOMAIN and KEYCLOAK_REALM'
  );
};

const getConfiguredJwksUri = (_issuers: string[], env: NodeJS.ProcessEnv = process.env): string | undefined => {
  const configured = env.KEYCLOAK_JWKS_URI?.trim();
  if (!configured) {
    return undefined;
  }
  // A single JWKS override is safe when there is one trusted issuer, or when the
  // operator explicitly points multiple issuer aliases at the same realm's keys.
  // Fail closed on obviously ambiguous config would be safer, but we keep support
  // for the documented split-host deployment.
  return validateJwksUri(configured);
};

const getAudience = (mobile: boolean, env: NodeJS.ProcessEnv = process.env): string[] => {
  const configured = parseList(mobile ? env.JWT_MOBILE_AUDIENCE : env.JWT_AUDIENCE);
  const mobileClientId = env.KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID?.trim() || 'adeyaClient';

  let audience: string[];
  if (0 < configured.length) {
    audience = configured;
  } else if (mobile) {
    audience = ['account', mobileClientId, ...parseList(env.JWT_AUDIENCE)];
  } else {
    audience = [
      'account',
      env.KEYCLOAK_MANAGEMENT_CLIENT_ID,
      env.KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID,
      env.ADMIN_KEYCLOAK_ID
    ];
  }

  const result = unique(audience);
  if (0 === result.length) {
    throw new Error('JWT verification is not configured: no allowed audience could be determined');
  }

  return result;
};

export const getJwtVerificationConfig = (
  mobile = false,
  env: NodeJS.ProcessEnv = process.env
): JwtVerificationConfig => ({
  issuers: getTrustedIssuers(env),
  audience: getAudience(mobile, env)
});

function buildProvider(jwksUri: string): SecretOrKeyProvider {
  return passportJwtSecret({
    cache: true,
    rateLimit: true,
    jwksRequestsPerMinute: 5,
    jwksUri
  });
}

/**
 * Builds a secret/key provider that only consults JWKS for configured trusted issuers.
 * The token's unverified `iss` is used ONLY as a lookup key into the configured
 * allowlist map; it never becomes a URL or trust anchor.
 */
export const createJwtSecretProvider = (
  issuers: string[],
  env: NodeJS.ProcessEnv = process.env
): SecretOrKeyProvider => {
  const providers = new Map<string, SecretOrKeyProvider>();
  const jwksUriOverride = getConfiguredJwksUri(issuers, env);
  const sharedProvider = jwksUriOverride ? buildProvider(jwksUriOverride) : undefined;

  for (const issuer of issuers) {
    const provider = sharedProvider ?? buildProvider(`${issuer}${CommonConstants.URL_KEYCLOAK_JWKS}`);
    providers.set(issuer, provider);
    providers.set(`${issuer}/`, provider);
  }

  Logger.log(`Trusted JWT issuers: ${issuers.join(', ')}`, 'JWT');

  return (request, token, done): void => {
    const decoded = decode(token);
    const issuer = decoded && 'object' === typeof decoded && 'string' === typeof decoded.iss ? decoded.iss : undefined;
    const provider = issuer ? providers.get(issuer) : undefined;
    if (!provider) {
      return done(new UnauthorizedException('JWT issuer is not trusted'));
    }

    return provider(request, token, (err, key) => {
      if (err) {
        return done(err);
      }
      if (!key) {
        return done(new UnauthorizedException('JWT signing key not found'));
      }
      return done(null, key);
    });
  };
};
