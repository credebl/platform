---
'api-gateway': patch
---

Revocable offers now allocate status-list indexes per kind of list: SD-JWT VCs get an IETF Token Status List and W3C VCs (`ldp_vc`, `jwt_vc_json`, `jwt_vc_json-ld`) a Bitstring Status List, even within one offer. Before, a W3C credential could be handed the org's SD-JWT token list, and the agent refused it with a 500. The migration adds a `listType` column to `status_list_allocation`; existing lists keep a null type, are still revocable, and are not reused for new credentials.
