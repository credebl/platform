# OpenBao 2.7 and AWS ECS deployments

OpenBao 2.7 removed the `file` storage backend. This page covers what that means if you run OpenBao as an ECS service. Nothing here was tested on ECS; the migration itself was tested locally with Docker (file to raft, then 2.7.3 on the result).

## Who is affected

- **Platform services (api-gateway, issuance, and so on): not affected.** They only use `BAO_URL`, `BAO_ROLE_ID` and `BAO_SECRET_ID`, and the secret paths and AppRole login are unchanged.
- **An OpenBao task that uses `storage "file"`: affected.** On 2.7 the container exits with `unknown storage type file`, ECS restarts it, and it crash-loops. The platform then cannot fetch secrets (`ENABLE_BAO=true`) and fails at start-up.
- **An OpenBao task already on raft, or a managed or external OpenBao: not affected.**
- Check by looking for `storage "file"` in the OpenBao config of your task definition (or the config file it mounts).

## Do not use a floating tag

If the task definition uses `openbao/openbao:latest`, a restart or redeploy can pull 2.7 and start the crash loop on its own. Pin a version, and migrate the data before moving the pin from 2.6.x to 2.7.x.

## Migrating the data

Take a backup first (an EFS backup or snapshot of the file system). A migrated store cannot be opened by 2.7 as `file` again, so the backup is your rollback.

1. Scale the OpenBao service to 0 so nothing writes while you migrate.
2. Run a one-off task from the **2.6.x** image (2.6.6 was tested; 2.7 cannot read `file`) that mounts the data volume, with this config:

   ```hcl
   storage_source "file" {
     path = "/openbao/file"
   }
   storage_destination "raft" {
     path    = "/openbao/raft"
     node_id = "openbao-1"
   }
   cluster_addr = "http://127.0.0.1:8201"
   ```

   Command: `bao operator migrate -config=<that file>`. Run it as root so it can create `/openbao/raft`, then make the new directory owned by the `openbao` user (`chown -R openbao:openbao /openbao/raft`), as in the README.
3. Change the server config to raft and the image to 2.7.x:

   ```hcl
   storage "raft" {
     path    = "/openbao/raft"
     node_id = "openbao-1"
   }
   api_addr     = "http://<address the platform uses>:8200"
   cluster_addr = "http://127.0.0.1:8201"
   ```

   `api_addr` is required by raft. Use the service discovery name or load balancer address the platform already uses for `BAO_URL`.
4. Scale back to 1 and unseal with your existing unseal key (or let your auto-unseal do it). Secrets, policies and AppRole credentials carry over, so `BAO_ROLE_ID` and `BAO_SECRET_ID` do not change.

## ECS-specific points

- **One task only.** Raft keeps its data in a single database file that one process locks. Run the service with desired count 1, and set the deployment to minimum healthy 0% and maximum 100% (stop-then-start). The default rolling update starts the new task while the old one still holds the file, and the new task fails to open it.
- **Use a persistent volume.** Mount EFS (or EBS on EC2 launch type) at the data path. Fargate task storage is ephemeral, and the vault would be empty after a restart. Raft on EFS depends on EFS file locking and its latency; load test it before relying on it, and keep EFS backups on.
- **Sealed after every restart.** With the default Shamir seal each new task starts sealed, and the platform cannot read secrets until someone unseals it. For ECS, configure an auto-unseal (for example `seal "awskms"`) so a replaced task comes back usable. This is an operations choice and not part of this change.
- **Storage path.** Keep the raft path on the persistent volume. If you reuse the old path for raft, empty it first; the migration needs a clean destination.
- **Rollback.** Moving the image back to 2.6.x on the raft data works only if the 2.6.x config also uses raft. To return to the old `file` store, restore the backup.
- **Health check.** `bao status` exits non-zero while sealed. Point the container or load balancer health check at `/v1/sys/health?standbyok=true&sealedcode=200` if you want a sealed task to stay in service (so you can unseal it); otherwise a sealed task is replaced in a loop.

## Order of changes

1. Back up the data volume.
2. Migrate with the 2.6.x one-off task.
3. Update the OpenBao config and image tag together, in one task definition revision.
4. Deploy, unseal, and check that a platform service can read its secrets (for example restart one service and look for `Successfully fetched secrets from OpenBao` in its log).
