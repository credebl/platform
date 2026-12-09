import { user } from '@prisma/client';

/**
 * The profile a cloud-wallet holder may read about themselves. `GET /users/profile` refuses holder accounts
 * (UserAccessGuard), so the holder wallet reads this instead.
 */
export interface IHolderProfile {
  id: string;
  email: string | null;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImg: string | null;
  isEmailVerified: boolean;
  publicProfile: boolean;
  createDateTime?: Date;
}

/**
 * Pick the public fields of the authenticated user. The request user is the whole user row merged with the
 * token claims, so the fields are listed one by one: never the password hash, client credentials or codes.
 */
export const toHolderProfile = (requestUser: Partial<user>): IHolderProfile => ({
  id: requestUser.id,
  email: requestUser.email ?? null,
  username: requestUser.username ?? null,
  firstName: requestUser.firstName ?? null,
  lastName: requestUser.lastName ?? null,
  profileImg: requestUser.profileImg ?? null,
  isEmailVerified: Boolean(requestUser.isEmailVerified),
  publicProfile: Boolean(requestUser.publicProfile),
  createDateTime: requestUser.createDateTime
});
