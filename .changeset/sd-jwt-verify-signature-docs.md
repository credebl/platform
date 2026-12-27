---
'api-gateway': patch
---

The `verify-signature` request docs and types now cover SD-JWT VC verification: `credential` accepts a compact SD-JWT VC, with optional `keyBinding`, `requiredClaimKeys` and `trustedIssuers`. The agent controller must be on a version that verifies SD-JWT VCs.
