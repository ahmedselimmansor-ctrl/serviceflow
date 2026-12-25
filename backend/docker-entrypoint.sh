#!/bin/sh
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[entrypoint] Applying database migrations..."
  ./node_modules/.bin/prisma migrate deploy
fi

# Demo seeding is strictly development-only. Production deployments with
# RUN_SEED=true (or unset) skip it, and prisma/seed.js independently refuses
# to run unless NODE_ENV=development.
if [ "${RUN_SEED:-true}" = "true" ]; then
  if [ "${NODE_ENV:-production}" = "development" ]; then
    echo "[entrypoint] NODE_ENV=development - running idempotent demo seed..."
    node prisma/seed.js
  else
    echo "[entrypoint] Skipping demo seed (NODE_ENV=${NODE_ENV:-production}; demo seeding is development-only)."
  fi
fi

echo "[entrypoint] Starting ServiceFlow API..."
exec node dist/main.js
