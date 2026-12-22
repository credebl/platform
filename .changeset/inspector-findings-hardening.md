---
'api-gateway': patch
---

Resolve the AWS Inspector findings for the platform container images: refresh the Node base image, remove npm/npx/corepack from the runtime images, drop the unused `fs` stub package and bump vulnerable transitive dependencies (ws, engine.io, websocket-driver, fast-uri, fast-xml-parser, follow-redirects, cross-spawn, glob, minimatch, brace-expansion). Every service and the API gateway now logs a line per dependency (NATS, database, Redis, Keycloak, RustFS, OpenBao) at startup, and `openbao-init.sh` retries the unseal step.

The default `agent-provisioning` image no longer includes aws-cli (and its Python packages). ECS/Fargate deployments must use the new `agent-provisioning-ecs` image, which is the same build with aws-cli included.
