---
'api-gateway': patch
---

Address open dependency and code-scanning alerts. Advisories for `aws-sdk` v2 and `cron-parser` remain open. Patches transitive dependency pins, replaces password-based CryptoJS encryption with scrypt/AES-256-GCM while still reading legacy ciphertext, prevents environment-controlled shell paths in the database seed, tightens URL/file handling, pins CI actions and Dockerfile tool downloads, scopes workflow permissions, and adds a security policy.

Upgrade notes:

- `GET /orgs/{orgId}/proofs` now returns `emailId` decrypted. Clients that decrypted it themselves should use the value as returned.
- Values written after the upgrade cannot be read by earlier releases, so rolling back is not supported, and old and new services should not run side by side.
