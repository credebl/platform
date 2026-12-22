---
'api-gateway': minor
---

Revoke some credentials of an OID4VC issuance session instead of all of them. `POST /orgs/{orgId}/openid4vc/issuance-sessions/{issuanceSessionId}/revoke` accepts an optional body `{ "entries": [{ "listId", "index" }] }` (1 to 100 entries); without a body every credential of the session is revoked, as before. Entries that are not credentials of the session return 400 and nothing is revoked; entries already revoked are skipped. The response `data` is now `{ revoked, alreadyRevoked }` (each a list of `{ listId, index }`) instead of the agent's response. Revocable credential offers now return `statusListAllocations` (position, credential configuration, format, `listId`, `index`, `statusListUri`, `statusListEntryId`) so a caller can revoke one credential later. A selective revoke fails with 500, after recording what was actually revoked, if the agent does not report a selective revoke: deploy the agent-controller release with selective revoke first.
