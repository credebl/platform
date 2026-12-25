---
'api-gateway': minor
---

OID4VC templates: `vcVersion` can now be `v2` for `ldp_vc` templates as well as `jwt_vc_json-ld`. A VCDM 2.0 `ldp_vc` template advertises the `eddsa-jcs-2022` Data Integrity cryptosuite and the `https://www.w3.org/ns/credentials/v2` context; it needs an agent-controller that signs VCDM 2.0 credentials as `di_vc`. The branch's `vcVersion` template setting and the `credentialVersion` envelope field work together: `credentialVersion: v2.0` still upgrades a VCDM 1.1 template's credential to VCDM 2.0.
