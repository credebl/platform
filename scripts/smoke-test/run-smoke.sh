#!/usr/bin/env bash
# Starts postgres, nats, redis, openbao, keycloak, rustfs, schema-file-server and every platform service from
# locally built images, then collects per-service logs + /health/ready and classifies them.
#
#   ./run-smoke.sh --build    build cred-smoke/<svc>:local images first (slow), then run
#   ./run-smoke.sh            run with the images already built
#   ./run-smoke.sh --down     tear everything down (containers, volumes, generated env/logs)
#
# Nothing is pushed anywhere; no host ports except 15000 (gateway) and 18080 (keycloak).
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$(cd ../.. && pwd)
export SMOKE_DIR=$PWD
COMPOSE="docker compose -p credebl-smoke -f docker-compose.smoke.yml"
APPS=(seed api-gateway user utility connection issuance ledger organization verification cloud-wallet geolocation
      notification webhook ecosystem oid4vc-issuance oid4vc-verification x509 agent-provisioning agent-service)
step() { printf '\n==> %s\n' "$*"; }

if [[ "${1:-}" == "--down" ]]; then
  $COMPOSE --profile apps down -v --remove-orphans
  rm -rf logs .env.smoke agent-config schemas 2>/dev/null \
    || docker run --rm -v "$PWD:/w" alpine rm -rf /w/logs /w/.env.smoke /w/agent-config /w/schemas
  exit 0
fi

if [[ "${1:-}" == "--build" ]]; then
  step "Building ${#APPS[@]} images (3 at a time)"
  printf '%s\n' "${APPS[@]}" | xargs -n1 -P3 ./build-image.sh
fi

step "Removing any previous smoke stack (fresh secrets, fresh volumes)"
$COMPOSE --profile apps down -v --remove-orphans >/dev/null 2>&1 || true

step "Generating .env.smoke"
python3 make-env.py
rm -rf logs; mkdir -p logs agent-config schemas
# The services run as uid 1001; hand them the two bind-mounted directories instead of making them world-writable.
docker run --rm -v "$PWD:/w" alpine sh -c 'chown 1001:1001 /w/agent-config /w/schemas && chmod 770 /w/agent-config /w/schemas' 

step "Starting infrastructure"
$COMPOSE up -d postgres nats redis openbao keycloak rustfs
for i in $(seq 1 60); do
  [[ "$(docker inspect -f '{{.State.Health.Status}}' smoke-postgres 2>/dev/null)" == healthy ]] && break; sleep 2
done

step "Bootstrapping Keycloak"
./keycloak-bootstrap.sh

step "Bootstrapping OpenBao (AppRole + secrets)"
for i in $(seq 1 30); do
  rc=0; docker exec smoke-openbao bao status >/dev/null 2>&1 || rc=$?   # 0 unsealed, 2 sealed/uninitialized, 1 unreachable
  [[ "$rc" -le 2 ]] && break; sleep 1
done
# Run isolated from any OpenBao credentials exported in the caller's shell (the init script prefers them)
BAO_OUT=$(env -u BAO_UNSEAL_KEY -u BAO_ROOT_TOKEN -u BAO_TOKEN -u BAO_ADDR -u BAO_SECRET_ID -u BAO_ROLE_ID \
  CONTAINER_NAME=smoke-openbao RESEND_API_KEY=smoke-resend-key "$ROOT/openbao-init.sh")
ROLE_ID=$(grep '^BAO_ROLE_ID=' <<<"$BAO_OUT" | cut -d= -f2-); SECRET_ID=$(grep '^BAO_SECRET_ID=' <<<"$BAO_OUT" | cut -d= -f2-)
[[ -n "$ROLE_ID" && -n "$SECRET_ID" ]] || { echo "OpenBao bootstrap did not return AppRole credentials" >&2; exit 1; }
python3 make-env.py "BAO_ROLE_ID=$ROLE_ID" "BAO_SECRET_ID=$SECRET_ID"

step "Creating RustFS buckets"
for i in $(seq 1 60); do
  docker run --rm --network credebl-smoke_default -e AWS_ACCESS_KEY_ID=rustfsadmin -e AWS_SECRET_ACCESS_KEY=rustfsadmin \
    -e AWS_DEFAULT_REGION=us-east-1 amazon/aws-cli --endpoint-url http://rustfs:9000 s3 ls >/dev/null 2>&1 && break; sleep 2
done
for b in credebl-file-sharing credebl-org-logo credebl-storeobject; do
  docker run --rm --network credebl-smoke_default -e AWS_ACCESS_KEY_ID=rustfsadmin -e AWS_SECRET_ACCESS_KEY=rustfsadmin \
    -e AWS_DEFAULT_REGION=us-east-1 amazon/aws-cli --endpoint-url http://rustfs:9000 s3 mb "s3://$b" 2>&1 | tail -1
done

step "Starting schema-file-server and all platform services"
$COMPOSE up -d schema-file-server
$COMPOSE --profile apps up -d "${APPS[@]}"

step "Waiting for the services (up to 4 minutes)"
ready() { local svc=$1 ms=$2; docker exec "smoke-$svc" node -e "fetch('http://127.0.0.1:8081/health/ready',{signal:AbortSignal.timeout($ms)}).then(async r=>{console.log(r.status+' '+await r.text());process.exit(r.status===200?0:1)}).catch(e=>{console.log('ERR '+e.message);process.exit(1)})" 2>/dev/null; }
deadline=$((SECONDS+240))
while [[ $SECONDS -lt $deadline ]]; do
  pending=0
  for s in "${APPS[@]}"; do
    [[ "$s" == seed || "$s" == api-gateway ]] && continue
    remaining=$((deadline-SECONDS))
    [[ $remaining -le 0 ]] && { pending=$((pending+1)); continue; }   # out of budget: count as not ready
    ready "$s" $(( (remaining < 5 ? remaining : 5) * 1000 )) >/dev/null || pending=$((pending+1))
  done
  [[ "$(docker inspect -f '{{.State.Status}}' smoke-seed)" == exited && $pending -eq 0 ]] && break
  remaining=$((deadline-SECONDS))
  [[ $remaining -gt 0 ]] && sleep $(( remaining < 5 ? remaining : 5 ))
done
sleep 15   # let the post-startup dependency probes and gateway config finish logging

step "Collecting logs and health"
for s in "${APPS[@]}"; do
  docker logs "smoke-$s" > "logs/$s.log" 2>&1 || true
  docker inspect -f '{{.State.Status}} exit={{.State.ExitCode}}' "smoke-$s" > "logs/$s.state"
  [[ "$s" == seed || "$s" == api-gateway ]] || ready "$s" 5000 > "logs/$s.health" || true
done
curl -s --max-time 10 -o logs/api-gateway.health.body -w '%{http_code} ' "http://localhost:15000/platform/health" > logs/api-gateway.health || true
# /platform/health is JWT-guarded by design: 401 proves the gateway is up and serving; startup dependency log lines prove its connections.
mkdir -p logs/infra
for infra in postgres nats redis openbao keycloak rustfs schema-file-server; do docker logs "smoke-$infra" > "logs/infra/$infra.log" 2>&1 || true; done

step "Report"
python3 analyze-logs.py | tee logs/REPORT.md
