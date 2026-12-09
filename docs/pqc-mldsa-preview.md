# Post-quantum signatures (ML-DSA): preview

> **Preview, off by default.** ES256 and EdDSA stay the defaults everywhere. ML-DSA is only used when a request asks
> for it. The API and encodings may change before general availability because some of the standards are still drafts.

The platform can drive the ML-DSA ([FIPS 204](https://csrc.nist.gov/pubs/fips/204/final)) support of
agent-controller: create ML-DSA `did:key` and `did:web` DIDs, issue SD-JWT VC and `jwt_vc_json-ld` credentials over
OID4VCI signed with them, revoke them through a Token Status List, and request credentials into a cloud wallet with an
ML-DSA holder key.

## Enable it

Set the same flag on the platform and on the organization agents:

```sh
PQC_PREVIEW_ENABLED=true
```

On the platform, `api-gateway` and `oid4vc-issuance` read it. With it unset or `false`, every ML-DSA request is
refused with:

> ML-DSA (post-quantum) signatures are a preview feature. Set PQC_PREVIEW_ENABLED=true to enable them.

The agent enforces the same rule, so enabling the flag on only one side still fails closed.

## What the platform supports

| Area                                     | Behaviour with the preview on                                                                                                                                                                |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /orgs/{orgId}/agents/did`          | `keyType` `ml-dsa-44`, `ml-dsa-65` or `ml-dsa-87`, for `method` `key` and `web` only, with a 32 character `seed` (or an imported key through `encryptedKey`)                                  |
| Cloud wallet DID creation                | Same rules as above                                                                                                                                                                          |
| Encrypted key import                     | ML-DSA private keys (AKP JWK or PKCS#8) can be sent in `encryptedKey`; the platform never sees them, the agent decides                                                                        |
| OID4VCI issuer metadata                  | For `dc+sd-jwt` and `jwt_vc_json-ld` templates signed by an ML-DSA organization DID, `credential_signing_alg_values_supported` is that algorithm (e.g. `["ML-DSA-65"]`)                      |
|                                          | `proof_signing_alg_values_supported` of those two formats also lists `ML-DSA-44`, `ML-DSA-65` and `ML-DSA-87`, after the classical algorithms                                                |
| Revocation                               | ML-DSA issuers revoke SD-JWT VCs through a Token Status List. A W3C Bitstring Status List is refused for an ML-DSA issuer DID: its JSON-LD suites are Ed25519 only                           |
| Cloud wallet holder binding              | `binding.signatureAlgorithm: "ML-DSA-44"` (or 65/87) in `new-key` mode. It is never chosen automatically                                                                                     |
| Cloud wallet existing-DID binding        | `binding.holderDidUrl` (and the flat `holderDidUrl` and primary DID) accept up to 8,192 characters, so an ML-DSA `did:key` DID URL (about 3,500 to 7,000 characters) fits                    |
| OID4VP verification                      | Unchanged on the platform: the agent verifies ML-DSA presentations                                                                                                                          |

## What it refuses

- ML-DSA for `did:indy` and `did:polygon`.
- `ldp_vc` offers signed by an ML-DSA organization DID (the platform issues `ldp_vc` with Ed25519 JSON-LD suites).
- W3C Bitstring Status List revocation for an ML-DSA issuer, for OID4VCI and DIDComm JSON-LD credentials alike.
- mdoc (ISO 18013-5) and X.509: the standard allows only ECDSA and EdDSA. Templates signed with an X.509 certificate
  keep their classical algorithm even when the organization DID is ML-DSA, and X.509 key types are unchanged.

## Upgrading

Two database migrations come with this change. Both are additive, and neither is undone by rolling back to an earlier
image, so roll back the services, not the database.

- `20261209120000_org_dids_did_unbounded` widens `org_dids.did` from `VARCHAR(500)` to `VARCHAR`. An ML-DSA `did:key`
  embeds the whole public key (about 1,800 to 3,500 characters). The column has no index, so this is a metadata-only
  change, and earlier images keep working against the wider column.
- `20261209130000_add_oid4vc_holder_presentation` adds the `oid4vc_holder_presentation` table: the cloud wallet's record
  of each OpenID4VP presentation a holder sends, which the holder's proof history lists. It keeps the verifier's
  `client_id`, the outcome and the answered credential query ids, never the presented credentials or claims. Earlier
  images ignore the table.

To give cloud-wallet holders ML-DSA, turn the preview on in the agent that the base wallet record
(`cloud_wallet_user_info` of type `CLOUD_BASE_WALLET`) already points to. Do not point the base wallet record at a new
agent: every holder's tenant lives in the base agent's wallet, so holders created on the old agent stop working until
the record points back to it.

## Notes

- Issuer metadata is rebuilt when the issuer or its templates change. After changing the organization's primary DID to
  or from ML-DSA, update the issuer (or a template) so the metadata advertises the right algorithm.
- ML-DSA credentials and DIDs are large (an SD-JWT VC is about 7–15 KB). Share offers by `credential_offer_uri` and
  presentation requests by `request_uri` rather than inline values or QR codes.
- The cloud wallet holds ML-DSA credentials only when its base agent runs an agent-controller with the preview on.
  Tenants of a base agent without ML-DSA support cannot create ML-DSA DIDs, request ML-DSA-bound credentials or verify
  ML-DSA-signed presentation requests.
- Few wallets and verifiers accept ML-DSA today. Use it only with parties you know support it, and keep a classical DID
  for everything else.

See the agent-controller `docs/pqc-preview.md` for the agent side: key storage (Node KMS, OpenBao Transit 2.7+),
the `mldsa44-jcs-2024` Data Integrity suite and standards status.
