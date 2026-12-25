---
'api-gateway': patch
---

Every claim and the type of a VCDM 1.1 `ldp_vc` credential issued over OID4VC are now covered by its signature. `Ed25519Signature2018`/`Ed25519Signature2020` leave out terms that the credential's `@context` doesn't define, so a claim could be changed and the credential still verified. The credential now carries an inline context that defines them; existing templates need no change. Credentials issued earlier stay unprotected and have to be reissued.

In verification requests, the type of these credentials expands to `https://www.w3.org/ns/credentials/issuer-dependent#<type>` instead of the bare `<type>`, so a DCQL `type_values` with the bare name no longer matches newly issued credentials. A claim name that can't be signed (empty, starting with `@`, or with both whitespace and `:` or `/`) is rejected with 422.
