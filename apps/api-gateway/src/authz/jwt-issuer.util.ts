import { CommonConstants } from '@credebl/common/common.constant';
import { decode } from 'jsonwebtoken';
import { Logger, UnauthorizedException } from '@nestjs/common';
import { passportJwtSecret } from 'jwks-rsa';
import { SecretOrKeyProvider } from 'passport-jwt';

const stripTrailingSlash = (value: string): string => {
  let end = value.length;
  while (0 < end && '/' === value[end - 1]) {
    end -= 1;
  }
  return value.slice(0, end);
};

const validateIssuer = (value: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('Invalid trusted JWT issuer');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (
    !('https:' === parsed.protocol || ('http:' === parsed.protocol && loopback)) ||
    parsed.username ||
    parsed.password ||
    /[?#\\\s]/.test(value)
  ) {
    throw new Error('Invalid trusted JWT issuer');
  }
  return stripTrailingSlash(parsed.href);
};

export const getTrustedJwtIssuers = (env: NodeJS.ProcessEnv = process.env): string[] => {
  const issuers = (env.JWT_TRUSTED_ISSUERS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (0 === issuers.length && env.KEYCLOAK_DOMAIN && env.KEYCLOAK_REALM) {
    issuers.push(`${stripTrailingSlash(env.KEYCLOAK_DOMAIN.trim())}/realms/${env.KEYCLOAK_REALM.trim()}`);
  }
  if (0 === issuers.length) {
    throw new Error('JWT_TRUSTED_ISSUERS or both KEYCLOAK_DOMAIN and KEYCLOAK_REALM must be configured');
  }
  return [...new Set(issuers.map(validateIssuer))];
};

export const trustedJwtOptions = (): { issuer: string[]; secretOrKeyProvider: SecretOrKeyProvider } => {
  const issuers = getTrustedJwtIssuers();
  const providers = new Map<string, SecretOrKeyProvider>();
  for (const issuer of issuers) {
    const provider = passportJwtSecret({
      cache: true,
      rateLimit: true,
      jwksRequestsPerMinute: 5,
      jwksUri: issuer + CommonConstants.URL_KEYCLOAK_JWKS
    });
    providers.set(issuer, provider);
    providers.set(`${issuer}/`, provider);
  }
  Logger.log(`Trusted JWT issuers: ${issuers.join(', ')}`, 'JWT');
  const secretOrKeyProvider: SecretOrKeyProvider = (request, token, done) => {
    const decoded = decode(token);
    const provider =
      decoded && 'object' === typeof decoded && 'string' === typeof decoded.iss
        ? providers.get(decoded.iss)
        : undefined;
    if (!provider) {
      return done(new UnauthorizedException('JWT issuer is not trusted'));
    }
    return provider(request, token, done);
  };
  return { issuer: [...providers.keys()], secretOrKeyProvider };
};
