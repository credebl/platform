-- ML-DSA (post-quantum) did:key identifiers embed the whole public key (about 1,800 to 3,500 characters),
-- so they do not fit VARCHAR(500). The column has no index, so widening it is a metadata-only change.
ALTER TABLE "org_dids" ALTER COLUMN "did" TYPE VARCHAR;
