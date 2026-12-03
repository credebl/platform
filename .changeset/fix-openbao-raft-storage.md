---
'api-gateway': patch
---

OpenBao 2.7 removed the `file` storage backend, so `config.hcl` now uses single-node raft storage. An existing OpenBao volume must be migrated once (see the README).
