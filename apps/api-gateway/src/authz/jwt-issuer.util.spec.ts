import { getTrustedJwtIssuers } from './jwt-issuer.util';

describe('trusted JWT issuers', () => {
  it('derives the Keycloak realm issuer when an explicit allowlist is not configured', () => {
    const env = { KEYCLOAK_DOMAIN: 'https://identity.example/', KEYCLOAK_REALM: 'platform' };
    expect(getTrustedJwtIssuers(env)).toEqual(['https://identity.example/realms/platform']);
  });

  it('supports an explicit issuer allowlist and removes duplicates', () => {
    expect(
      getTrustedJwtIssuers({
        JWT_TRUSTED_ISSUERS:
          'https://id-a.example/realms/a, https://id-b.example/realms//b///,https://id-a.example/realms/a'
      })
    ).toEqual(['https://id-a.example/realms/a', 'https://id-b.example/realms//b']);
  });

  it('preserves an explicit HTTPS port for exact token issuer matching', () => {
    const issuer = 'https://identity.example:443/realms/platform';
    expect(getTrustedJwtIssuers({ JWT_TRUSTED_ISSUERS: issuer })).toEqual([issuer]);
  });

  it('fails closed when no trusted issuer configuration exists', () => {
    expect(() => getTrustedJwtIssuers({})).toThrow('JWT_TRUSTED_ISSUERS');
  });

  it('allows HTTP only for explicit loopback issuers', () => {
    const loopbackEnv = { JWT_TRUSTED_ISSUERS: 'http://localhost:8080/realms/platform' };
    expect(getTrustedJwtIssuers(loopbackEnv)).toEqual(['http://localhost:8080/realms/platform']);
    expect(() => getTrustedJwtIssuers({ JWT_TRUSTED_ISSUERS: 'http://identity.example/realms/platform' })).toThrow(
      'Invalid trusted JWT issuer'
    );
  });
});
