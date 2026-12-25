# High availability

The `docker-compose.yml` in this repository runs **one copy of everything on one host**, so it is not highly
available. Only `api-gateway` serves HTTP; the other services take requests from NATS.

## What you can replicate

| Part | More than one copy? |
| --- | --- |
| `api-gateway` | Yes, behind a load balancer. **Live notifications (Socket.IO) are not shared between replicas**, so clients can miss events. Run one replica if you depend on them. |
| Other services | Yes. NATS gives each request to one replica. |
| `agent-provisioning`, `agent-service` | Run one of each. They share files on local disk. |

## Dependencies

| Dependency | For high availability |
| --- | --- |
| PostgreSQL | Automatic failover behind one address. See [database connections](database-connections.md) for sizing. |
| NATS | A cluster, with every server listed in `NATS_URL`. A request in flight when a replica stops can be lost. |
| Redis | Automatic failover behind one address, with persistence on. The platform supports no Cluster, Sentinel, password or TLS, so keep Redis on a private network. |
| Keycloak | Follow the [Keycloak high availability guides](https://www.keycloak.org/high-availability/introduction). |
| Object storage and OpenBao (optional) | Use a replicated or managed setup. |

Use the [health endpoints](microservice-health-endpoints.md) for liveness and readiness checks.

## Back up

Replicas do not replace backups. Back up, and test restoring, the platform database, every agent wallet database, the
Keycloak database, object storage, and your secrets, including `CRYPTO_PRIVATE_KEY`.

The project has not published load or failover test results, so test failover in your own environment.
