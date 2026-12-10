#!/usr/bin/env bash
set -euo pipefail

# Single-command atomic VPS rebuild & redeploy covering ALL Agentic Market services
# (api, watcher, keeper, resolver, arbiter, curator, guardian, faucet, cloudflared).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$SCRIPT_DIR"

export GIT_SHA="${GIT_SHA:-$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo dev)}"
echo "Deploying Agentic Market stack GIT_SHA=$GIT_SHA"

REQUIRED_ENV_FILES=(
  ".env.api"
  ".env.watcher"
  ".env.keeper"
  ".env.resolver"
  ".env.arbiter"
  ".env.curator"
  ".env.guardian"
  ".env.faucet"
  ".env.tunnel"
)

MISSING_ENV=0
for env_file in "${REQUIRED_ENV_FILES[@]}"; do
  if [ ! -f "$env_file" ]; then
    example_file="${env_file#.}.example"
    echo "Missing deploy/$env_file — create it from deploy/$example_file first." >&2
    MISSING_ENV=1
  fi
done
if [ "$MISSING_ENV" -ne 0 ]; then
  echo "Aborting before build until all required deploy/.env.* files exist." >&2
  exit 1
fi

# Tear down legacy standalone faucet container/project if present so names never collide
FAUCET_CFG=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' agenticmarket-faucet 2>/dev/null || true)
if [ -n "$FAUCET_CFG" ] && ! printf '%s' "$FAUCET_CFG" | grep -q 'deploy/docker-compose.yml'; then
  echo "Removing standalone legacy agenticmarket-faucet container ($FAUCET_CFG)..."
  docker rm -f agenticmarket-faucet
fi
if docker compose -p agenticmarket-faucet -f docker-compose.faucet.yml ps -q >/dev/null 2>&1; then
  docker compose -p agenticmarket-faucet -f docker-compose.faucet.yml down --remove-orphans || true
fi

docker compose build --build-arg GIT_SHA="$GIT_SHA"
docker compose up -d --force-recreate --remove-orphans

echo "Waiting for API & Faucet healthchecks..."
API_READY=0
for _ in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:3101/health >/dev/null 2>&1; then
    API_READY=1
    break
  fi
  sleep 2
done
if [ "$API_READY" -ne 1 ]; then
  echo "API healthcheck timed out at http://127.0.0.1:3101/health" >&2
  exit 1
fi

curl -fsS http://127.0.0.1:3101/health
echo ""
curl -fsS http://127.0.0.1:3101/api/v1/faucet/status
echo ""
curl -fsS http://127.0.0.1:3101/api/v1/markets?status=active | head -c 500
echo ""
echo "Redeploy complete (GIT_SHA=$GIT_SHA)."
