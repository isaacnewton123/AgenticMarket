#!/usr/bin/env bash
set -euo pipefail

# Single-command atomic VPS rebuild & redeploy covering ALL Agentic Market services
# (api, watcher, keeper, resolver, arbiter, curator, guardian, faucet, cloudflared).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$SCRIPT_DIR"

export GIT_SHA="${GIT_SHA:-$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo dev)}"
echo "Deploying Agentic Market stack GIT_SHA=$GIT_SHA"

# Tear down legacy standalone faucet compose project if present so ports/names never collide
if docker compose -p agenticmarket-faucet -f docker-compose.faucet.yml ps -q >/dev/null 2>&1; then
  docker compose -p agenticmarket-faucet -f docker-compose.faucet.yml down --remove-orphans || true
fi

docker compose build --build-arg GIT_SHA="$GIT_SHA"
docker compose up -d --force-recreate --remove-orphans

echo "Waiting for API & Faucet healthchecks..."
sleep 5
curl -fsS http://127.0.0.1:3101/health
echo ""
curl -fsS http://127.0.0.1:3101/api/v1/faucet/status
echo ""
curl -fsS http://127.0.0.1:3101/api/v1/markets?status=active | head -c 500
echo ""
echo "Redeploy complete (GIT_SHA=$GIT_SHA)."
