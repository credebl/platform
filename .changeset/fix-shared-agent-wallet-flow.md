---
'api-gateway': patch
---

Fix the shared agent wallet flow. Creating a wallet no longer creates the connection invitation, so a storage or messaging failure can no longer leave a half-created wallet that returns `409` on retry; create the invitation afterwards with `POST /orgs/{orgId}/connections`. Deleting a wallet no longer returns `500` for a wallet without a DID, only uses the platform admin key for shared agents, and removes the wallet on the agent before the database rows so a failure can be retried.
