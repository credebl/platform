/* eslint-disable camelcase -- resource_access is the claim name in the access token */
import * as CryptoJS from 'crypto-js';

import { encryptSecret } from '../../../libs/common/src/crypto.helper';
import { VerificationService } from './verification.service';

// this path alias is not mapped for Jest, and the class is only needed as a constructor type
jest.mock('@credebl/user-activity', () => ({ UserActivityService: class {} }), { virtual: true });

describe('VerificationService.getProofPresentations emailId', () => {
  const secret = 'unit-test-secret';
  const previousSecret = process.env.CRYPTO_PRIVATE_KEY;

  beforeAll(() => {
    process.env.CRYPTO_PRIVATE_KEY = secret;
  });

  afterAll(() => {
    process.env.CRYPTO_PRIVATE_KEY = previousSecret;
  });

  const withRole = (name: string): object => ({ userOrgRoles: [{ orgId: 'org', orgRole: { name } }] });

  const listed = async (emailId: string | null, user: object = withRole('verifier')): Promise<string | null> => {
    const service = Object.create(VerificationService.prototype);
    Object.assign(service, {
      logger: { warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
      verificationRepository: {
        getAllProofRequests: async () => ({ proofRequestsCount: 1, proofRequestsList: [{ id: '1', emailId }] })
      },
      _getSchemaAndOrganizationDetails: async () => []
    });
    const response = await service.getProofPresentations(user, 'org', { pageSize: 10, pageNumber: 1 });
    return response.data[0].emailId;
  };

  it('decrypts a value written in the current format', async () => {
    const stored = encryptSecret(JSON.stringify('holder@example.com'), secret);
    await expect(listed(stored)).resolves.toBe('holder@example.com');
  });

  it('decrypts a value written by earlier releases', async () => {
    const stored = CryptoJS.AES.encrypt(JSON.stringify('holder@example.com'), secret).toString();
    await expect(listed(stored)).resolves.toBe('holder@example.com');
  });

  it('leaves plain values as they are', async () => {
    await expect(listed('holder@example.com')).resolves.toBe('holder@example.com');
    await expect(listed('Not Available')).resolves.toBe('Not Available');
    await expect(listed(null)).resolves.toBeNull();
    await expect(listed('U2FsdGVkX1holder@example.com')).resolves.toBe('U2FsdGVkX1holder@example.com');
  });

  it('decrypts only for owners, admins and verifiers', async () => {
    const stored = encryptSecret(JSON.stringify('holder@example.com'), secret);

    for (const role of ['owner', 'admin', 'verifier']) {
      await expect(listed(stored, withRole(role))).resolves.toBe('holder@example.com');
    }
    for (const role of ['issuer', 'member', 'holder']) {
      await expect(listed(stored, withRole(role))).resolves.toBe('Not Available');
    }
    await expect(listed('plain@example.com', withRole('member'))).resolves.toBe('plain@example.com');
  });

  it('takes roles from the token first and ignores other organisations', async () => {
    const stored = encryptSecret(JSON.stringify('holder@example.com'), secret);
    const fromToken = { resource_access: { org: { roles: ['admin'] } } };
    const elsewhere = { userOrgRoles: [{ orgId: 'other', orgRole: { name: 'owner' } }] };

    await expect(listed(stored, fromToken)).resolves.toBe('holder@example.com');
    await expect(listed(stored, elsewhere)).resolves.toBe('Not Available');
    await expect(
      listed(stored, { ...withRole('owner'), resource_access: { org: { roles: ['member'] } } })
    ).resolves.toBe('Not Available');
  });

  it('does not return ciphertext it cannot decrypt', async () => {
    const stored = encryptSecret(JSON.stringify('holder@example.com'), 'another-secret');
    await expect(listed(stored)).resolves.toBe('Not Available');
  });
});
