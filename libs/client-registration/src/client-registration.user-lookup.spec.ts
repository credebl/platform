import { NotFoundException } from '@nestjs/common';

import { KeycloakUrlService } from '../../keycloak-url/src/keycloak-url.service';
import { ClientRegistrationService } from './client-registration.service';

interface IFakeUser {
  id: string;
  username: string;
}

describe('ClientRegistrationService Keycloak user lookup', () => {
  const realm = 'test-realm';
  const token = 'test-token';

  let users: IFakeUser[];
  let httpPut: jest.Mock;
  let httpPost: jest.Mock;
  let service: ClientRegistrationService;

  // Behaves like Keycloak's user search: a substring match unless `exact=true` is sent.
  const searchUsers = async (url: string): Promise<IFakeUser[]> => {
    const query = new URL(url).searchParams;
    const username = query.get('username').toLowerCase();

    const exact = 'true' === query.get('exact');

    return users.filter((user) => (exact ? user.username === username : user.username.includes(username)));
  };

  const account = (email: string): never => ({ email, password: 'test-password' }) as never;

  const usersUrl = `http://keycloak.test/admin/realms/${realm}/users`;
  const passwordResetUrl = (userId: string): string => `${usersUrl}/${userId}/reset-password`;

  beforeEach(() => {
    process.env.KEYCLOAK_DOMAIN = 'http://keycloak.test/';
    users = [{ id: 'longer-id', username: 'bob@example.com' }];
    httpPut = jest.fn().mockResolvedValue({});
    httpPost = jest.fn().mockImplementation(async (url: string, payload: { email: string }) => {
      users.push({ id: 'new-id', username: payload.email.toLowerCase() });
    });
    const commonService = { httpGet: jest.fn(searchUsers), httpPost, httpPut };
    service = new ClientRegistrationService(commonService as never, new KeycloakUrlService());
  });

  it('sets the password of the new user, not of one whose username contains theirs', async () => {
    await expect(service.createUser(account('ob@example.com'), realm, token)).resolves.toEqual({
      keycloakUserId: 'new-id'
    });
    expect(httpPut).toHaveBeenCalledTimes(1);
    expect(httpPut.mock.calls[0][0]).toBe(passwordResetUrl('new-id'));
  });

  it('resets the password of the matching user only', async () => {
    users.push({ id: 'own-id', username: 'ob@example.com' });

    await service.resetPasswordOfUser(account('ob@example.com'), realm, token);

    expect(httpPut.mock.calls[0][0]).toBe(passwordResetUrl('own-id'));
  });

  it('changes no password when no username matches', async () => {
    await expect(service.resetPasswordOfUser(account('ob@example.com'), realm, token)).rejects.toThrow(
      NotFoundException
    );
    expect(httpPut).not.toHaveBeenCalled();
  });

  it('matches usernames without regard to case and keeps a plus sign', async () => {
    users.push({ id: 'plus-id', username: 'a.person+tag@example.com' });

    await service.resetPasswordOfUser(account('A.Person+tag@Example.com'), realm, token);

    expect(httpPut.mock.calls[0][0]).toBe(passwordResetUrl('plus-id'));
  });

  it('registerKeycloakUser returns the ID of the matching user', async () => {
    await expect(service.registerKeycloakUser({ email: 'ob@example.com' } as never, realm, token)).resolves.toEqual({
      keycloakUserId: 'new-id'
    });
  });
});
