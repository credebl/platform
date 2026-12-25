import { DEFAULT_BULK_ISSUANCE_CONCURRENCY, getBulkIssuanceConcurrency } from './bulk-issuance.config';

describe('getBulkIssuanceConcurrency', () => {
  const original = process.env.BULK_ISSUANCE_CONCURRENCY;

  beforeEach(() => {
    delete process.env.BULK_ISSUANCE_CONCURRENCY;
  });

  afterAll(() => {
    if (original === undefined) {
      delete process.env.BULK_ISSUANCE_CONCURRENCY;
    } else {
      process.env.BULK_ISSUANCE_CONCURRENCY = original;
    }
  });

  it('uses a positive whole number', () => {
    expect(getBulkIssuanceConcurrency('8')).toBe(8);
  });

  it('reads the environment variable', () => {
    process.env.BULK_ISSUANCE_CONCURRENCY = '12';
    expect(getBulkIssuanceConcurrency()).toBe(12);
  });

  it.each([undefined, '', '0', '-1', '1.5', 'many'])('falls back to the default for %p', (value) => {
    expect(getBulkIssuanceConcurrency(value)).toBe(DEFAULT_BULK_ISSUANCE_CONCURRENCY);
  });
});
