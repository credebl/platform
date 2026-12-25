/* eslint-disable camelcase */
import * as crypto from 'crypto';
import * as http from 'http';
import * as jwt from 'jsonwebtoken';

import { AddressInfo } from 'net';
import { AuthzService } from './authz.service';
import { JwtStrategy } from './jwt.strategy';
import { MobileJwtStrategy } from './mobile-jwt.strategy';
import { OrganizationService } from '../organization/organization.service';
import { UserService } from '../user/user.service';
import { getJwtVerificationConfig } from './keycloak-jwt.config';

interface KeyPair {
  privateKey: string;
  publicKey: string;
  kid: string;
}

interface AuthResult {
  status: 'success' | 'fail' | 'error';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  err?: any;
}

const generateKeyPair = (kid: string): KeyPair => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });

  return { privateKey, publicKey, kid };
};

function jwksFor(keyPair: KeyPair): Record<string, unknown> {
  const jwk = crypto.createPublicKey(keyPair.publicKey).export({ format: 'jwk' });
  return { keys: [{ ...jwk, kid: keyPair.kid, use: 'sig', alg: 'RS256' }] };
}

function startJwksServer(keyPair: KeyPair): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url?.endsWith('/protocol/openid-connect/certs')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(jwksFor(keyPair)));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function signToken(keyPair: KeyPair, payload: Record<string, unknown>): string {
  return jwt.sign(payload, keyPair.privateKey, {
    algorithm: 'RS256',
    keyid: keyPair.kid,
    expiresIn: '5m'
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function authenticate(strategy: any, token: string): Promise<AuthResult> {
  return new Promise((resolve) => {
    strategy.success = (payload: unknown): void => resolve({ status: 'success', payload });
    strategy.fail = (err: unknown): void => resolve({ status: 'fail', err });
    strategy.error = (err: unknown): void => resolve({ status: 'error', err });
    strategy.authenticate({ headers: { authorization: `Bearer ${token}` } });
  });
}

const ENV_KEYS = [
  'JWT_TRUSTED_ISSUERS',
  'KEYCLOAK_DOMAIN',
  'KEYCLOAK_REALM',
  'KEYCLOAK_ISSUER',
  'KEYCLOAK_JWKS_URI',
  'JWT_AUDIENCE',
  'JWT_MOBILE_AUDIENCE',
  'KEYCLOAK_MANAGEMENT_CLIENT_ID',
  'KEYCLOAK_MANAGEMENT_ADEYA_CLIENT_ID',
  'ADMIN_KEYCLOAK_ID'
];

describe('Keycloak JWT strategies', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const trustedKey = generateKeyPair('trusted-key');
  const attackerKey = generateKeyPair('attacker-key');

  let trustedServer: http.Server;
  let attackerServer: http.Server;
  let trustedIssuer: string;
  let attackerIssuer: string;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let authzService: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let usersService: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let organizationService: any;

  beforeAll(async () => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }

    const trusted = await startJwksServer(trustedKey);
    const attacker = await startJwksServer(attackerKey);
    trustedServer = trusted.server;
    attackerServer = attacker.server;
    trustedIssuer = `${trusted.baseUrl}/realms/credebl-platform`;
    attackerIssuer = attacker.baseUrl;

    process.env.KEYCLOAK_DOMAIN = `${trusted.baseUrl}/`;
    process.env.KEYCLOAK_REALM = 'credebl-platform';
    process.env.KEYCLOAK_MANAGEMENT_CLIENT_ID = 'credeblClient';
    delete process.env.KEYCLOAK_ISSUER;
    delete process.env.KEYCLOAK_JWKS_URI;
    delete process.env.JWT_AUDIENCE;
    delete process.env.JWT_MOBILE_AUDIENCE;
  });

  afterAll(async () => {
    for (const key of ENV_KEYS) {
      if (undefined === savedEnv[key]) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    await Promise.all([
      new Promise<void>((resolve) => trustedServer.close(() => resolve())),
      new Promise<void>((resolve) => attackerServer.close(() => resolve()))
    ]);
  });

  beforeEach(() => {
    delete process.env.JWT_TRUSTED_ISSUERS;
    delete process.env.KEYCLOAK_ISSUER;
    delete process.env.KEYCLOAK_JWKS_URI;
    delete process.env.JWT_AUDIENCE;
    delete process.env.JWT_MOBILE_AUDIENCE;
    process.env.KEYCLOAK_DOMAIN = `${trustedIssuer.split('/realms/')[0]}/`;
    process.env.KEYCLOAK_REALM = 'credebl-platform';
    process.env.KEYCLOAK_MANAGEMENT_CLIENT_ID = 'credeblClient';

    authzService = { checkSession: jest.fn().mockResolvedValue({ id: 'session-1' }) };
    usersService = {
      getUserByUserIdInKeycloak: jest.fn().mockResolvedValue(null),
      findUserinKeycloak: jest.fn().mockResolvedValue({ id: 'db-user-1' })
    };
    organizationService = { findOrganizationOwner: jest.fn() };
  });

  function createStrategy(): JwtStrategy {
    return new JwtStrategy(
      usersService as unknown as UserService,
      organizationService as unknown as OrganizationService,
      authzService as unknown as AuthzService
    );
  }

  it('derives trusted issuer and audience from existing KEYCLOAK_DOMAIN/KEYCLOAK_REALM config', () => {
    const config = getJwtVerificationConfig();
    expect(config.issuers).toEqual([trustedIssuer]);
    expect(config.audience).toContain('account');
    expect(config.audience).toContain('credeblClient');
    expect(getJwtVerificationConfig(true).audience).toContain('adeyaClient');
  });

  it('fails closed when no trusted issuer configuration is available', () => {
    delete process.env.KEYCLOAK_DOMAIN;
    delete process.env.KEYCLOAK_REALM;
    delete process.env.KEYCLOAK_ISSUER;
    delete process.env.JWT_TRUSTED_ISSUERS;
    expect(() => getJwtVerificationConfig()).toThrow(/JWT verification is not configured/);
  });

  it('rejects a token whose issuer points at an attacker-controlled key server', async () => {
    const strategy = createStrategy();
    // The attacker serves a matching JWKS at ${issuer}/protocol/openid-connect/certs,
    // which the previous unverified-decode implementation trusted.
    const forgedToken = signToken(attackerKey, {
      iss: attackerIssuer,
      aud: ['account'],
      sub: 'victim-user-id',
      sid: 'forged-session',
      gty: 'password',
      resource_access: { '11111111-1111-4111-8111-111111111111': { roles: ['platform-admin'] } }
    });

    const result = await authenticate(strategy, forgedToken);
    expect(result.status).not.toBe('success');
    expect(authzService.checkSession).not.toHaveBeenCalled();
  });

  it('accepts a properly signed token from the configured issuer', async () => {
    const strategy = createStrategy();
    const token = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['account', 'credeblClient'],
      sub: 'user-1',
      sid: 'session-1',
      gty: 'password'
    });

    const result = await authenticate(strategy, token);
    expect(result.status).toBe('success');
    expect(result.payload.sub).toBe('user-1');
    expect(authzService.checkSession).toHaveBeenCalledWith('session-1');
  });

  it('rejects a token with an unexpected audience', async () => {
    const strategy = createStrategy();
    const token = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['unrelated-service'],
      sub: 'user-1',
      sid: 'session-1',
      gty: 'password'
    });

    expect((await authenticate(strategy, token)).status).not.toBe('success');
    expect(authzService.checkSession).not.toHaveBeenCalled();
  });

  it('rejects a user token without a session', async () => {
    const strategy = createStrategy();
    const token = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['account'],
      sub: 'user-1',
      gty: 'password'
    });

    expect((await authenticate(strategy, token)).status).not.toBe('success');
    expect(authzService.checkSession).not.toHaveBeenCalled();
  });

  it('rejects a user token when its session cannot be confirmed', async () => {
    authzService.checkSession.mockResolvedValue(null);
    const strategy = createStrategy();
    const token = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['account'],
      sub: 'user-1',
      sid: 'missing-session',
      gty: 'password'
    });

    expect((await authenticate(strategy, token)).status).not.toBe('success');
  });

  it('allows client-credentials service tokens without a session', async () => {
    const strategy = createStrategy();
    const token = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['account'],
      sub: 'service-account-user',
      client_id: 'credeblClient',
      gty: 'client_credentials'
    });

    const result = await authenticate(strategy, token);
    expect(result.status).toBe('success');
    expect(result.payload.client_id).toBe('credeblClient');
    expect(authzService.checkSession).not.toHaveBeenCalled();
  });

  // Claim shape of a Keycloak client_credentials token for an organisation client
  // (ClientRegistrationService.createClient): no `aud`, no `sid`, no `gty`.
  const orgId = '9b2f4c1e-7d3a-4e58-9a0b-2c6d1f8e4a57';
  const orgTokenClaims = (): Record<string, unknown> => ({
    iss: trustedIssuer,
    typ: 'Bearer',
    sub: 'service-account-user',
    azp: orgId,
    client_id: orgId,
    preferred_username: `service-account-${orgId}`,
    scope: 'email profile'
  });

  const givenOrgOwner = (): void => {
    organizationService.findOrganizationOwner.mockResolvedValue({
      userOrgRoles: [{ id: 'uor-1', userId: 'owner-1', orgRoleId: 'role-1', orgId, user: { id: 'owner-1' } }]
    });
  };

  it('accepts an organisation client-credentials token as issued by Keycloak', async () => {
    givenOrgOwner();
    const result = await authenticate(createStrategy(), signToken(trustedKey, orgTokenClaims()));

    expect(result.status).toBe('success');
    expect(result.payload.userOrgRoles[0].orgId).toBe(orgId);
    expect(organizationService.findOrganizationOwner).toHaveBeenCalledWith(orgId);
    expect(authzService.checkSession).not.toHaveBeenCalled();
  });

  it.each([
    ['has no client_id', { client_id: undefined }],
    ['was issued to another client', { azp: 'credeblClient' }],
    ['does not belong to the service account', { preferred_username: 'user@example.com' }],
    ['carries a password grant type', { gty: 'password' }],
    ['names an unrelated audience', { aud: ['unrelated-service'] }],
    ['carries an empty audience', { aud: [] }],
    ['belongs to a non-UUID client', { client_id: 'some-client', azp: 'some-client' }]
  ])('rejects a token without audience and session that %s', async (_case, overrides) => {
    givenOrgOwner();
    const token = signToken(trustedKey, { ...orgTokenClaims(), ...overrides });

    expect((await authenticate(createStrategy(), token)).status).not.toBe('success');
    expect(organizationService.findOrganizationOwner).not.toHaveBeenCalled();
  });

  it('still requires an audience on a user token that has a session', async () => {
    const token = signToken(trustedKey, { iss: trustedIssuer, sub: 'user-1', sid: 'session-1' });

    expect((await authenticate(createStrategy(), token)).status).not.toBe('success');
    expect(authzService.checkSession).not.toHaveBeenCalled();
  });

  it('rejects an organisation token signed by an untrusted key', async () => {
    givenOrgOwner();
    const token = signToken(attackerKey, orgTokenClaims());

    expect((await authenticate(createStrategy(), token)).status).not.toBe('success');
    expect(organizationService.findOrganizationOwner).not.toHaveBeenCalled();
  });

  it('rejects a mobile token from an unknown issuer even with a valid azp', async () => {
    const strategy = new MobileJwtStrategy();
    const forgedToken = signToken(attackerKey, {
      iss: attackerIssuer,
      aud: ['account', 'adeyaClient'],
      azp: 'adeyaClient',
      sub: 'victim-user-id'
    });

    expect((await authenticate(strategy, forgedToken)).status).not.toBe('success');
  });

  it('accepts a mobile token from the configured issuer with a valid azp', async () => {
    const strategy = new MobileJwtStrategy();
    const token = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['account', 'adeyaClient'],
      azp: 'adeyaClient',
      sub: 'user-1'
    });

    expect((await authenticate(strategy, token)).status).toBe('success');
  });

  it('rejects a mobile token with an unexpected azp', async () => {
    const strategy = new MobileJwtStrategy();
    const token = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['account', 'adeyaClient'],
      azp: 'some-other-client',
      sub: 'user-1'
    });

    expect((await authenticate(strategy, token)).status).not.toBe('success');
  });

  it('supports JWT_TRUSTED_ISSUERS with a split JWKS URI for internal/external Keycloak hosts', async () => {
    process.env.JWT_TRUSTED_ISSUERS = 'http://keycloak:8080/realms/credebl-platform';
    process.env.KEYCLOAK_JWKS_URI = `${trustedIssuer}/protocol/openid-connect/certs`;
    process.env.JWT_AUDIENCE = 'credebl-api';

    const config = getJwtVerificationConfig();
    expect(config.issuers).toEqual(['http://keycloak:8080/realms/credebl-platform']);
    expect(config.audience).toEqual(['credebl-api']);

    const strategy = createStrategy();
    const token = signToken(trustedKey, {
      iss: 'http://keycloak:8080/realms/credebl-platform',
      aud: ['credebl-api'],
      sub: 'user-1',
      sid: 'session-1',
      gty: 'password'
    });

    expect((await authenticate(strategy, token)).status).toBe('success');
  });

  it('keeps backward compatibility for existing KEYCLOAK_ISSUER config', async () => {
    process.env.KEYCLOAK_ISSUER = 'https://public.keycloak.example/realms/credebl-platform';
    process.env.KEYCLOAK_JWKS_URI = `${trustedIssuer}/protocol/openid-connect/certs`;
    process.env.JWT_AUDIENCE = 'credebl-api';

    const strategy = createStrategy();
    const token = signToken(trustedKey, {
      iss: 'https://public.keycloak.example/realms/credebl-platform',
      aud: ['credebl-api'],
      sub: 'user-1',
      sid: 'session-1',
      gty: 'password'
    });

    expect((await authenticate(strategy, token)).status).toBe('success');
  });

  it('supports multiple trusted issuers without trusting unknown ones', async () => {
    process.env.JWT_TRUSTED_ISSUERS = `${trustedIssuer},https://other.example/realms/credebl-platform`;
    const strategy = createStrategy();

    const accepted = signToken(trustedKey, {
      iss: trustedIssuer,
      aud: ['account', 'credeblClient'],
      sub: 'user-1',
      sid: 'session-1',
      gty: 'password'
    });
    expect((await authenticate(strategy, accepted)).status).toBe('success');

    const unknown = signToken(trustedKey, {
      iss: 'https://unknown.example/realms/credebl-platform',
      aud: ['account', 'credeblClient'],
      sub: 'user-1',
      sid: 'session-1',
      gty: 'password'
    });
    expect((await authenticate(strategy, unknown)).status).not.toBe('success');
  });
});
