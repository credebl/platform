---
'api-gateway': minor
---

`POST /orgs/:orgId/agents/sign` accepts `dataTypeToSign: "sdJwt"` with `sdJwtPayload` and returns a signed SD-JWT VC as `{ "credential": "<compact SD-JWT VC>" }`, without an exchange protocol. It is signed with the organisation's primary DID, or with the organisation's own DID named in `issuerDid`. The agent controller must be on a version that signs SD-JWT VCs.
