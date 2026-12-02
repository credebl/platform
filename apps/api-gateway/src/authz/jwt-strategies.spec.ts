import { generateKeyPairSync } from 'node:crypto';
import { sign } from 'jsonwebtoken';
import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { JwtStrategy } from './jwt.strategy';
import { MobileJwtStrategy } from './mobile-jwt.strategy';
import { UserService } from '../user/user.service';

jest.mock('../user/user.service', () => ({ UserService: class {} }));
jest.mock('../organization/organization.service', () => ({ OrganizationService: class {} }));
jest.mock('./authz.service', () => ({ AuthzService: class {} }));

let issuer: string;
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const requests: string[] = [];
const server = createServer((request, response) => {
  requests.push(request.url);
  response.setHeader('Content-Type', 'application/json');
  response.end(
    JSON.stringify({
      keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256', use: 'sig' }]
    })
  );
});

beforeAll(async () => {
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/realms/platform`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
const originalEnv = process.env;

describe.each(['regular', 'mobile'])('%s JWT strategy', (client) => {
  let strategy: JwtStrategy | MobileJwtStrategy;

  beforeEach(() => {
    process.env = { ...originalEnv, KEYCLOAK_DOMAIN: 'http://keycloak:8080', JWT_TRUSTED_ISSUERS: issuer };
    requests.length = 0;
    strategy =
      'mobile' === client
        ? new MobileJwtStrategy()
        : new JwtStrategy(
            { findUserinKeycloak: async () => ({ id: 'test-user' }) } as unknown as UserService,
            null,
            null
          );
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  const authenticate = (token: string): Promise<boolean> =>
    new Promise((resolve, reject) => {
      Object.assign(strategy, { success: () => resolve(true), fail: () => resolve(false), error: reject });
      strategy.authenticate({ headers: { authorization: `Bearer ${token}` } } as Parameters<
        JwtStrategy['authenticate']
      >[0]);
    });

  it('accepts a signed token from the configured public realm', async () => {
    const token = sign({ sub: 'user', azp: 'adeyaClient' }, keys.privateKey, {
      issuer,
      keyid: 'fixture',
      algorithm: 'RS256'
    });
    await expect(authenticate(token)).resolves.toBe(true);
    expect(requests).toEqual(['/realms/platform/protocol/openid-connect/certs']);
  });

  it('rejects an unlisted realm before looking up a signing key', async () => {
    const token = sign({ sub: 'user', azp: 'adeyaClient' }, keys.privateKey, {
      issuer: `${issuer}-other`,
      keyid: 'fixture',
      algorithm: 'RS256'
    });
    await expect(authenticate(token)).resolves.toBe(false);
    expect(requests).toHaveLength(0);
  });

  it('rejects an invalid signature for a trusted issuer', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const token = sign({ sub: 'user', azp: 'adeyaClient' }, other.privateKey, {
      issuer,
      keyid: 'fixture',
      algorithm: 'RS256'
    });
    await expect(authenticate(token)).resolves.toBe(false);
  });
});
