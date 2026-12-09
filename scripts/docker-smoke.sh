#!/usr/bin/env bash
# Smoke test of the Docker image (CI and local: `npm run test:docker`).
#   1. builds the image (SKIP_BUILD=1 to reuse an existing one)
#   2. prepares a data volume created by an older image running as root, holding a legacy
#      push subscription (old colliding id)
#   3. runs the container and checks: health check, HTTP answers, unprivileged user, volume
#      ownership, subscription migration, no front-end dependency, graceful stop
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash on Windows: keep /app paths untouched

IMAGE="${1:-easydash:smoke}"
NAME="easydash-smoke-$$"
VOLUME="easydash-smoke-data-$$"
PORT="${SMOKE_PORT:-3995}"
LEGACY_ID="aHR0cHM6Ly9mY20uZ29vZ2xlYXBpcy5j"

cleanup() {
    docker rm -f "$NAME" > /dev/null 2>&1 || true
    docker volume rm "$VOLUME" > /dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
    echo "ÉCHEC : $*" >&2
    docker logs "$NAME" 2>&1 | tail -30 >&2 || true
    exit 1
}
ok() { echo "OK : $*"; }

if [ "${SKIP_BUILD:-0}" != "1" ]; then
    docker build -t "$IMAGE" .
fi

# ── Legacy data volume (root-owned, old subscription id) ─────────────────────
LEGACY_JSON="[{\"id\":\"$LEGACY_ID\",\"subscription\":{\"endpoint\":\"https://fcm.googleapis.com/fcm/send/legacy-device\",\"keys\":{\"p256dh\":\"k\",\"auth\":\"a\"}},\"deviceName\":\"legacy\",\"createdAt\":1}]"
docker volume create "$VOLUME" > /dev/null
docker run --rm --user root --entrypoint sh -e LEGACY_JSON="$LEGACY_JSON" -v "$VOLUME:/app/data" "$IMAGE" \
    -c 'printf "%s" "$LEGACY_JSON" > /app/data/subscriptions.json && chown -R root:root /app/data'

# ── Run ───────────────────────────────────────────────────────────────────────
docker run -d --name "$NAME" -p "$PORT:3000" -v "$VOLUME:/app/data" \
    --health-interval=2s --health-start-period=20s "$IMAGE" > /dev/null

status=""
for _ in $(seq 1 45); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$NAME")"
    [ "$status" = "healthy" ] && break
    [ "$status" = "unhealthy" ] && fail "healthcheck en échec"
    sleep 1
done
[ "$status" = "healthy" ] || fail "conteneur pas healthy après 45 s (statut : $status)"
ok "healthcheck"

[ "$(curl -fsS "http://127.0.0.1:$PORT/health")" = "OK" ] || fail "/health"
curl -fsS "http://127.0.0.1:$PORT/" | grep -q '<div id="root"' || fail "index.html non servi"
curl -fsSI "http://127.0.0.1:$PORT/" | grep -qi '^content-security-policy:' || fail "en-tête CSP absent"
ok "front-end servi avec CSP"

user="$(docker exec "$NAME" sh -c "ps -o user,pid | awk '\$2 == 1 { print \$1 }'")"
[ "$user" = "node" ] || fail "le processus principal tourne en '$user' au lieu de 'node'"
ok "processus principal non-root (node)"

owner="$(docker exec "$NAME" stat -c '%u' /app/data/subscriptions.json)"
[ "$owner" = "1000" ] || fail "subscriptions.json appartient à l'uid $owner (attendu 1000)"
ok "volume de données repris par l'utilisateur node"

if docker exec "$NAME" grep -q "$LEGACY_ID" /app/data/subscriptions.json; then
    fail "l'ancien identifiant d'abonnement n'a pas été migré"
fi
ok "abonnement push migré"

docker exec "$NAME" sh -c 'test -d /app/node_modules/express && test -d /app/node_modules/web-push' \
    || fail "dépendances serveur manquantes"
for dep in react react-dom recharts vite lucide-react firebase typescript; do
    if docker exec "$NAME" test -d "/app/node_modules/$dep"; then
        fail "dépendance front '$dep' présente dans l'image d'exécution"
    fi
done
ok "uniquement les dépendances serveur"

start=$(date +%s)
docker stop -t 10 "$NAME" > /dev/null
elapsed=$(( $(date +%s) - start ))
[ "$elapsed" -lt 6 ] || fail "arrêt en ${elapsed}s (SIGTERM ignoré ?)"
[ "$(docker inspect -f '{{.State.ExitCode}}' "$NAME")" = "0" ] || fail "code de sortie non nul"
ok "arrêt propre sur SIGTERM (${elapsed}s)"

echo "Image : $(docker image inspect -f '{{.Size}}' "$IMAGE" | awk '{ printf "%.0f Mo", $1 / 1000000 }')"
echo "Test Docker réussi."
