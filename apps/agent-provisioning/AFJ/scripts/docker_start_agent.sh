#!/bin/sh

START_TIME=$(date +%s)

AGENCY=$1
EXTERNAL_IP=$2
WALLET_NAME=$3
WALLET_PASSWORD=$4
RANDOM_SEED=$5
WEBHOOK_HOST=$6
WALLET_STORAGE_HOST=$7
WALLET_STORAGE_PORT=$8
WALLET_STORAGE_USER=$9
WALLET_STORAGE_PASSWORD=${10}
CONTAINER_NAME=${11}
PROTOCOL=${12}
TENANT=${13}
AFJ_VERSION=${14}
INDY_LEDGER=${15}
INBOUND_ENDPOINT=${16}
SCHEMA_FILE_SERVER_URL=${17}
AGENT_API_KEY=${18}
ADMIN_PORT_FILE="$PWD/agent-provisioning/AFJ/port-file/last-admin-port.txt"
INBOUND_PORT_FILE="$PWD/agent-provisioning/AFJ/port-file/last-inbound-port.txt"
ADMIN_PORT=8001
INBOUND_PORT=9001

echo "AGENCY: $AGENCY"
echo "EXTERNAL_IP: $EXTERNAL_IP"
echo "WALLET_NAME: $WALLET_NAME"
echo "WALLET_PASSWORD: $WALLET_PASSWORD"
echo "RANDOM_SEED: $RANDOM_SEED"
echo "WEBHOOK_HOST: $WEBHOOK_HOST"
echo "WALLET_STORAGE_HOST: $WALLET_STORAGE_HOST"
echo "WALLET_STORAGE_PORT: $WALLET_STORAGE_PORT"
echo "WALLET_STORAGE_USER: $WALLET_STORAGE_USER"
echo "WALLET_STORAGE_PASSWORD: $WALLET_STORAGE_PASSWORD"
echo "CONTAINER_NAME: $CONTAINER_NAME"
echo "PROTOCOL: $PROTOCOL"
echo "TENANT: $TENANT"
echo "AFJ_VERSION: $AFJ_VERSION"
echo "INDY_LEDGER: $INDY_LEDGER"

increment_port() {
    local port="$1"
    local lower_limit="$2"

    while [ "$port" -le "$lower_limit" ]; do
        port=$((port + 1))  # Increment the port using arithmetic expansion
    done

    echo "$port"
}

# Check if admin port file exists and if not, create and initialize it
if [ ! -e "$ADMIN_PORT_FILE" ]; then
    echo "$ADMIN_PORT" > "$ADMIN_PORT_FILE"
fi

# Read the last used admin port number from the file
last_used_admin_port=$(cat "$ADMIN_PORT_FILE")
echo "Last used admin port: $last_used_admin_port"

# Increment the admin port number starting from the last used port
last_used_admin_port=$(increment_port "$last_used_admin_port" "$last_used_admin_port")

# Save the updated admin port number back to the file and update the global variable
echo "$last_used_admin_port" > "$ADMIN_PORT_FILE"
ADMIN_PORT="$last_used_admin_port"

# Check if inbound port file exists and if not, create and initialize it
if [ ! -e "$INBOUND_PORT_FILE" ]; then
    echo "$INBOUND_PORT" > "$INBOUND_PORT_FILE"
fi

# Read the last used inbound port number from the file
last_used_inbound_port=$(cat "$INBOUND_PORT_FILE")
echo "Last used inbound port: $last_used_inbound_port"

# Increment the inbound port number starting from the last used port
last_used_inbound_port=$(increment_port "$last_used_inbound_port" "$last_used_inbound_port")

# Save the updated inbound port number back to the file and update the global variable
echo "$last_used_inbound_port" > "$INBOUND_PORT_FILE"
INBOUND_PORT="$last_used_inbound_port"

echo "Last used admin port: $ADMIN_PORT"
echo "Last used inbound port: $INBOUND_PORT"

echo "AGENT SPIN-UP STARTED"

if [ -d "${PWD}/agent-provisioning/AFJ/endpoints" ]; then
  echo "Endpoints directory exists."
else
  echo "Error: Endpoints directory does not exists."
  mkdir -p ${PWD}/agent-provisioning/AFJ/endpoints
fi

if [ -d "${PWD}/agent-provisioning/AFJ/agent-config" ]; then
  echo "Endpoints directory exists."
else
  echo "Error: Endpoints directory does not exists."
  mkdir -p ${PWD}/agent-provisioning/AFJ/agent-config
fi

AGENT_ENDPOINT="${PROTOCOL}://${EXTERNAL_IP}:${INBOUND_PORT}"

echo "-----$AGENT_ENDPOINT----"
CONFIG_FILE="${PWD}/agent-provisioning/AFJ/agent-config/${AGENCY}_${CONTAINER_NAME}.json"

# Check if the file exists
if [ -f "$CONFIG_FILE" ]; then
  # If it exists, remove the file
  rm "$CONFIG_FILE"
fi


cat <<EOF >${CONFIG_FILE}
{
  "label": "${AGENCY}_${CONTAINER_NAME}",
  "walletId": "$WALLET_NAME",
  "walletKey": "$WALLET_PASSWORD",
  "walletType": "postgres",
  "walletUrl": "$WALLET_STORAGE_HOST:$WALLET_STORAGE_PORT",
  "walletAccount": "$WALLET_STORAGE_USER",
  "walletPassword": "$WALLET_STORAGE_PASSWORD",
  "walletAdminAccount": "$WALLET_STORAGE_USER",
  "walletAdminPassword": "$WALLET_STORAGE_PASSWORD",
  "walletScheme": "ProfilePerWallet",
  "indyLedger": $INDY_LEDGER,
  "endpoint": [
    "$AGENT_ENDPOINT"
  ],
  "autoAcceptConnections": true,
  "autoAcceptCredentials": "contentApproved",
  "autoAcceptProofs": "contentApproved",
  "logLevel": 2,
  "inboundTransport": [
    {
      "transport": "$PROTOCOL",
      "port": $INBOUND_PORT
    }
  ],
  "outboundTransport": [
    "$PROTOCOL"
  ],
  "webhookUrl": "$WEBHOOK_HOST/wh/$AGENCY",
  "adminPort": $ADMIN_PORT,
  "tenancy": $TENANT,
  "schemaFileServerURL": "$SCHEMA_FILE_SERVER_URL",
  "apiKey": "$AGENT_API_KEY"
}
EOF

FILE_NAME="docker-compose_${AGENCY}_${CONTAINER_NAME}.yaml"

DOCKER_COMPOSE="${PWD}/agent-provisioning/AFJ/${FILE_NAME}"

# Check if the file exists
if [ -f "$DOCKER_COMPOSE" ]; then
  # If it exists, remove the file
  rm "$DOCKER_COMPOSE"
fi
echo ${PWD}
cat <<EOF >${DOCKER_COMPOSE}
version: '3'

services:
  agent:  
    image: $AFJ_VERSION

    container_name: ${AGENCY}_${CONTAINER_NAME}
    restart: always
    environment:
      AFJ_REST_LOG_LEVEL: 1
      ROOT_PATH: ${ROOT_PATH}
    env_file:
      - /app/agent.env
    ports:
     - ${INBOUND_PORT}:${INBOUND_PORT}
     - ${ADMIN_PORT}:${ADMIN_PORT}
   
    volumes: 
      - ${ROOT_PATH}:/agent-config   
      
    command: --auto-accept-connections --config /agent-config/${AGENCY}_${CONTAINER_NAME}.json
      
volumes:
  pgdata:
  agent-indy_client:
  agent-tmp:
EOF

if [ $? -eq 0 ]; then
  cd agent-provisioning/AFJ
  echo "docker-compose generated successfully!"
  echo "================="
  echo "spinning up the container"
  echo "================="
  echo "container-name::::::${CONTAINER_NAME}"
  echo "file-name::::::$FILE_NAME"

  # Every generated compose file defines a service called `agent`. Without a per-agent project name,
  # docker-compose treats a new agent's `agent` service as the previous agent's and recreates (kills) its
  # container. Same naming as start_agent.sh: lowercase, anything outside [a-z0-9_] replaced by `_`.
  PROJECT_NAME=$(echo "${AGENCY}_${CONTAINER_NAME}" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9_]/_/g')
  # Re-provisioning the same agency/container name keeps replacing that agent's own container, as before
  docker rm -f "${AGENCY}_${CONTAINER_NAME}" >/dev/null 2>&1 || true
  docker-compose -p "${PROJECT_NAME}" -f $FILE_NAME up -d
  if [ $? -eq 0 ]; then

    # An agent is ready when it issues a token for the configured API key. `GET /agent` cannot be used:
    # it answers 401 whenever an API key is set. The old `netstat | grep ADMIN_PORT` guard only sees ports
    # listening in this container's own network namespace, so it never matched an agent published on the host.
    agent_ready() {
      if [ -n "${AGENT_API_KEY}" ]; then
        agentResponse=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 -X POST -H "authorization: ${AGENT_API_KEY}" "http://${EXTERNAL_IP}:${ADMIN_PORT}/agent/token")  # NOSONAR: plain http to the agent admin port on its own host
      else
        agentResponse=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "http://${EXTERNAL_IP}:${ADMIN_PORT}/agent")  # NOSONAR: plain http to the agent admin port on its own host
      fi
      [ "$agentResponse" = "200" ]
    }

    n=0
    until [ "$n" -ge 6 ]; do
      if agent_ready; then
        echo "Agent is running" && break
      else
        echo "Agent is not running (HTTP ${agentResponse})"
        n=$((n + 1))
        sleep 10
      fi
    done

    echo "Creating agent config"
 
    ENDPOINT="${PWD}/endpoints/${AGENCY}_${CONTAINER_NAME}.json"

    # Check if the file exists
    if [ -f "$ENDPOINT" ]; then
    # If it exists, remove the file
    rm "$ENDPOINT"
    fi
    mkdir -p "$PWD/agent-provisioning/AFJ/endpoints"
    cat <<EOF >${ENDPOINT}
    {
        "CONTROLLER_ENDPOINT":"${EXTERNAL_IP}:${ADMIN_PORT}"
    }
EOF

    echo "Agent config created"
  else
    echo "==============="
    echo "ERROR : Failed to spin up the agent!"
    echo "===============" && exit 125
  fi
else
  echo "ERROR : Failed to execute!" && exit 125
fi

echo "Total time elapsed: $(date -ud "@$(($(date +%s) - $START_TIME))" +%T) (HH:MM:SS)"