---
'api-gateway': patch
---

Pin the compose images to v2.3.1 and OpenBao to 2.7.3. OpenBao 2.7 removed the `file` storage backend, so `config.hcl` now uses single-node raft storage. An existing OpenBao volume must be migrated once (see the README).
