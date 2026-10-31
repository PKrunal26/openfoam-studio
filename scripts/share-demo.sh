#!/usr/bin/env bash
# Share a local OpenFOAM Studio instance over a Cloudflare tunnel, behind a password.
# Everything it starts is killed when this script exits.
set -euo pipefail

cd "$(dirname "$0")/.."

PORT="${OFS_PORT:-3456}"
PROXY_PORT="${OFS_PROXY_PORT:-3457}"
TUNNEL_NAME="${OFS_TUNNEL_NAME:-ofs-demo}"

if [ ! -d renderer/dist ]; then
  echo "renderer/dist is missing. Run: npm run build:renderer" >&2
  exit 1
fi

if [ -z "${OFS_DEMO_PASSWORD:-}" ]; then
  # Single command, no pipeline: a SIGPIPE here would trip pipefail and exit silently.
  OFS_DEMO_PASSWORD="$(openssl rand -hex 10)"
  export OFS_DEMO_PASSWORD
  echo "Generated a one-off password for this session."
fi

pids=()
cleanup() {
  echo ""
  echo "Shutting the demo down."
  for pid in "${pids[@]:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Starting the application server on 127.0.0.1:$PORT"
OFS_HOST=127.0.0.1 OFS_PORT="$PORT" npx tsx demo/server.ts &
pids+=($!)

for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$PORT/api/identity" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS "http://127.0.0.1:$PORT/api/identity" >/dev/null || { echo "The server did not come up." >&2; exit 1; }

echo "Starting the password gate on 127.0.0.1:$PROXY_PORT"
npx tsx demo/startPublicProxy.ts &
pids+=($!)
sleep 1

echo ""
if [ -f "$HOME/.cloudflared/config.yml" ] && cloudflared tunnel info "$TUNNEL_NAME" >/dev/null 2>&1; then
  echo "Opening the named tunnel '$TUNNEL_NAME'."
  echo "Password: $OFS_DEMO_PASSWORD"
  echo ""
  cloudflared tunnel run "$TUNNEL_NAME" &
  pids+=($!)
else
  echo "No named tunnel configured; using a temporary URL."
  echo "Password: $OFS_DEMO_PASSWORD"
  echo "Watch for the trycloudflare.com address below and send that link."
  echo ""
  cloudflared tunnel --url "http://127.0.0.1:$PROXY_PORT" &
  pids+=($!)
fi

echo "Press Ctrl-C to take the demo offline."
wait
