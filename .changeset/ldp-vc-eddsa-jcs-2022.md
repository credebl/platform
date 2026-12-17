---
'api-gateway': patch
---

OID4VC issuer metadata now lists `eddsa-jcs-2022` in `credential_signing_alg_values_supported` for `ldp_vc` credential configurations, next to `Ed25519Signature2018`, `Ed25519Signature2020` and `EdDSA`. VCDM 2.0 `ldp_vc` credentials are signed by the agent with a W3C Data Integrity proof using that cryptosuite (Ed25519 issuer keys), so wallets can now see from the metadata which proof they will receive. Existing configurations and VCDM 1.1 credentials are unchanged.
