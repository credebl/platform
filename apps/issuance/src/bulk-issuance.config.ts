export const DEFAULT_BULK_ISSUANCE_CONCURRENCY = 50;

/** Rows of a bulk issuance that one issuance service instance processes at the same time. */
export const getBulkIssuanceConcurrency = (value = process.env.BULK_ISSUANCE_CONCURRENCY): number => {
  const concurrency = Number(value);
  return Number.isInteger(concurrency) && 0 < concurrency ? concurrency : DEFAULT_BULK_ISSUANCE_CONCURRENCY;
};
