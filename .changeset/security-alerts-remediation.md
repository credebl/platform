---
'api-gateway': patch
---

Resolve open dependency and code-scanning alerts. Patches transitive dependency pins, replaces password-based CryptoJS encryption with scrypt/AES-256-GCM while still reading legacy ciphertext, prevents environment-controlled shell paths in the database seed, tightens URL/file handling, pins CI actions and Dockerfile tool downloads, scopes workflow permissions, and adds a security policy.
