#!/usr/bin/env bash
# Creates the realm and the two service-account clients the platform expects, inside the smoke Keycloak.
# Reads client ids/secrets from .env.smoke so they match what the services are configured with.
set -euo pipefail
cd "$(dirname "$0")"
KC=smoke-keycloak
kc() { docker exec "$KC" /opt/keycloak/bin/kcadm.sh "$@"; }
val() { local key=$1; grep -E "^${key}=" .env.smoke | tail -1 | cut -d= -f2-; }

REALM=$(val KEYCLOAK_REALM)
MGMT_ID=$(val KEYCLOAK_MANAGEMENT_CLIENT_ID); MGMT_SECRET=$(val KEYCLOAK_MANAGEMENT_CLIENT_SECRET)
ADMIN_ID=$(val ADMIN_KEYCLOAK_ID);            ADMIN_SECRET=$(val ADMIN_KEYCLOAK_SECRET)

echo "==> Waiting for Keycloak admin API..."
for i in $(seq 1 90); do
  kc config credentials --server http://localhost:8080 --realm master --user admin --password admin >/dev/null 2>&1 && break
  sleep 2
  [[ "$i" == 90 ]] && { echo "Keycloak did not become ready" >&2; exit 1; }
done

echo "==> Creating realm '$REALM'"
kc get "realms/$REALM" >/dev/null 2>&1 || kc create realms -s "realm=$REALM" -s enabled=true >/dev/null

# Service-account clients with the realm-management roles the platform needs (users, clients, realm config)
ROLES=(manage-users view-users query-users manage-clients view-clients query-clients manage-realm view-realm)
for pair in "$MGMT_ID:$MGMT_SECRET" "$ADMIN_ID:$ADMIN_SECRET"; do
  id=${pair%%:*}; secret=${pair#*:}
  echo "==> Client '$id'"
  if [[ -z "$(kc get clients -r "$REALM" -q "clientId=$id" --fields id --format csv --noquotes 2>/dev/null)" ]]; then
    kc create clients -r "$REALM" -s "clientId=$id" -s enabled=true -s publicClient=false \
      -s serviceAccountsEnabled=true -s standardFlowEnabled=true -s directAccessGrantsEnabled=true \
      -s 'redirectUris=["*"]' -s "secret=$secret" >/dev/null
  fi
  args=(); for r in "${ROLES[@]}"; do args+=(--rolename "$r"); done
  kc add-roles -r "$REALM" --uusername "service-account-$(echo "$id" | tr '[:upper:]' '[:lower:]')" --cclientid realm-management "${args[@]}"
done
echo "==> Keycloak bootstrap done (realm '$REALM', clients '$MGMT_ID', '$ADMIN_ID')"
