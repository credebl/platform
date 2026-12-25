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

  const listed = async (emailId: string | null): Promise<string | null> => {
    const service = Object.create(VerificationService.prototype);
    Object.assign(service, {
      logger: { warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
      verificationRepository: {
        getAllProofRequests: async () => ({ proofRequestsCount: 1, proofRequestsList: [{ id: '1', emailId }] })
      },
      _getSchemaAndOrganizationDetails: async () => []
    });
    const response = await service.getProofPresentations({ id: 'user' }, 'org', { pageSize: 10, pageNumber: 1 });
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

  it('does not return ciphertext it cannot decrypt', async () => {
    const stored = encryptSecret(JSON.stringify('holder@example.com'), 'another-secret');
    await expect(listed(stored)).resolves.toBe('Not Available');
  });
});
