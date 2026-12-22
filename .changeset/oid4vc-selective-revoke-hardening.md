---
'api-gateway': patch
---

Revoking selected credentials of an OID4VC issuance session now succeeds only when the agent reports exactly the selected entries. An empty, partial or unreadable report fails with 500, and only the entries the agent reported are recorded as revoked, so the others can be retried. Before, an incomplete report was recorded as a revoke of every selected entry.
