---
'api-gateway': patch
---

Smaller service images and a more reliable agent spin-up. Service images install production dependencies only and share the same `node_modules` layer, so they are 17% to 63% smaller (`agent-provisioning` 2.67 GB to 1.25 GB, or 987 MB with the build arg `INSTALL_AWS_CLI=false`; `agent-service` 1.73 GB to 929 MB; `seed` 1.09 GB to 893 MB). The seed image no longer needs `ts-node`. Agent spin-up now waits for `POST /agent/token` to return 200 and starts each agent in its own compose project, so a new agent no longer recreates the previous agent's container. `docker-compose.yml` declares `platform-volume` and runs the Bun schema-file-server image `ghcr.io/ayanworks/schema-file-server` (private package, needs `docker login ghcr.io`); that server refuses to start unless `JWT_TOKEN_SECRET` is set, so generate one with `openssl rand -base64 32`.
