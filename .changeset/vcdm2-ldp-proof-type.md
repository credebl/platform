---
'api-gateway': minor
---

OID4VC issuers can choose the proof of VCDM 2.0 `ldp_vc` credentials: `eddsa-jcs-2022` (W3C Data Integrity, the default), `Ed25519Signature2018` or `Ed25519Signature2020`. An `ldp_vc` template takes an optional `template.proofType`, and each offered credential an optional `proofType` that overrides it (also accepted on the direct-to-agent offer). It applies when the template's `vcVersion` is `v2` or the offer's `credentialVersion` is `v2.0`; a template's `proofType` is ignored for VCDM 1.1 credentials, and an offer's `proofType` on VCDM 1.1 or another format is rejected with 400.

The issuer metadata of an `ldp_vc` template now lists the proof it is signed with in `credential_signing_alg_values_supported`: the `proofType` for a `v2` template, `Ed25519Signature2018` and `Ed25519Signature2020` for VCDM 1.1. `EdDSA`, a JWS algorithm that never applies to an `ldp_vc` proof, is no longer listed.

Sending a `proofType` needs an agent-controller that supports it (credebl/agent-controller#539); older agents reject such offers.
