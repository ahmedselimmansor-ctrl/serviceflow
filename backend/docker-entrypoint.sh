#!/bin/sh
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[entrypoint] Applying database migrations..."
  ./node_modules/.bin/prisma migrate deploy
fi

if [ "${RUN_SEED:-true}" = "true" ]; then
  echo "[entrypoint] Seeding demo data (idempotent)..."
  node prisma/seed.js
fi

echo "[entrypoint] Starting ServiceFlow API..."
exec node dist/main.js
