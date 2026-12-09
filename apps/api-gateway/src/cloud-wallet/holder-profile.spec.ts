import { toHolderProfile } from './holder-profile';

describe('toHolderProfile', () => {
  const created = new Date('2026-12-01T00:00:00Z');

  it('returns only the public profile fields of the request user', () => {
    const profile = toHolderProfile({
      id: 'user-1',
      email: 'holder@example.test',
      username: 'holder',
      firstName: 'Pat',
      lastName: 'Holder',
      profileImg: null,
      isEmailVerified: true,
      publicProfile: false,
      createDateTime: created,
      password: 'hash',
      clientId: 'client',
      clientSecret: 'secret',
      verificationCode: 'code',
      keycloakUserId: 'kc-1',
      ...{ userRole: ['holder'], sub: 'kc-1' }
    } as never);

    expect(profile).toEqual({
      id: 'user-1',
      email: 'holder@example.test',
      username: 'holder',
      firstName: 'Pat',
      lastName: 'Holder',
      profileImg: null,
      isEmailVerified: true,
      publicProfile: false,
      createDateTime: created
    });
  });

  it('fills missing optional fields with null and false', () => {
    expect(toHolderProfile({ id: 'user-2', createDateTime: created })).toMatchObject({
      email: null,
      firstName: null,
      isEmailVerified: false,
      publicProfile: false
    });
  });
});
