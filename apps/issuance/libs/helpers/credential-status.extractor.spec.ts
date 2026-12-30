import { extractCredentialStatusDetails } from './credential-status.extractor';

describe('extractCredentialStatusDetails', () => {
  it('accepts an exact W3C v2 context URL', () => {
    const result = extractCredentialStatusDetails({
      '@context': ['https://www.w3.org/ns/credentials/v2']
    } as never);

    expect(result.credentialVersion).toBe('v2.0');
  });

  it('ignores a context that only contains the v2 URL as a substring', () => {
    const result = extractCredentialStatusDetails({
      '@context': ['https://evil.example/https://www.w3.org/ns/credentials/v2']
    } as never);

    expect(result.credentialVersion).toBeUndefined();
  });

  it('ignores object contexts and malformed URLs', () => {
    const result = extractCredentialStatusDetails({
      '@context': [{ '@vocab': 'https://www.w3.org/ns/credentials/v2' }, 'not a url']
    } as never);

    expect(result.credentialVersion).toBeUndefined();
  });

  it('infers v1 from a status list URI when no v2 context is present', () => {
    const result = extractCredentialStatusDetails({
      credentialStatus: { statusListCredential: 'https://example.com/status/123' }
    } as never);

    expect(result.credentialVersion).toBe('v1.0');
    expect(result.statusListId).toBe('123');
  });
});
