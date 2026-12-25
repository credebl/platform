import { DEFAULT_BULK_ISSUANCE_CONCURRENCY, getBulkIssuanceConcurrency } from './bulk-issuance.config';

describe('getBulkIssuanceConcurrency', () => {
  it('uses a positive whole number', () => {
    expect(getBulkIssuanceConcurrency('8')).toBe(8);
  });

  it.each([undefined, '', '0', '-1', '1.5', 'many'])('falls back to the default for %p', (value) => {
    expect(getBulkIssuanceConcurrency(value)).toBe(DEFAULT_BULK_ISSUANCE_CONCURRENCY);
  });
});
