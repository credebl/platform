---
'api-gateway': patch
---

Fix organizations getting stuck after a failed shared wallet creation. When the platform admin agent key is missing or cannot be decrypted, the incomplete wallet record is now removed, so DID creation no longer returns `404 API key is not found` and a retry no longer returns `409`. An old incomplete record (no agent type or tenant, older than 15 minutes) is also cleared on retry. The error now says the platform admin agent key is missing or cannot be decrypted instead of a generic `Invalid Credentials`.
