---
'api-gateway': minor
---

ML-DSA (post-quantum) signatures preview, off by default behind `PQC_PREVIEW_ENABLED`. With it on, organizations and cloud wallets can create ML-DSA-44/65/87 `did:key` and `did:web` DIDs, OID4VCI issues SD-JWT VC and `jwt_vc_json-ld` credentials signed with them and lets holders bind ML-DSA keys, and an ML-DSA issuer revokes through a Token Status List (a W3C Bitstring Status List is refused). mdoc, X.509 and `ldp_vc` never use ML-DSA. It needs an agent-controller release with ML-DSA support. The cloud wallet also records the OpenID4VP presentations a holder sends (`GET /oid4vc/holder/presentations`, without the presented credentials) and serves the holder's own profile (`GET /holder/profile`), which `/users/profile` refuses to holders. Two additive migrations: `org_dids.did` becomes unbounded `VARCHAR`, and the new `oid4vc_holder_presentation` table.
