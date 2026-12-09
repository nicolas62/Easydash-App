#!/bin/sh
set -e

# The push subscriptions volume (/app/data) may have been created by an older image that
# ran as root: hand it over to the unprivileged "node" user, then drop privileges.
if [ "$(id -u)" = "0" ]; then
    mkdir -p /app/data
    chown -R node:node /app/data 2>/dev/null || true
    exec su-exec node "$@"
fi

exec "$@"
