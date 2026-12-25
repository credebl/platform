---
'api-gateway': patch
---

NATS clients are now set up after the configuration secrets have loaded, so NKey seeds (or `NATS_PASSWORD`) can be kept
in OpenBao at `BAO_SECRET_PATH` instead of in environment variables. Previously a service failed to start with
`NKEY_SEED is not provided`. Deployments that set them in the environment need no change.
