#!/usr/bin/env bash
set -euo pipefail

# Safe deploy for the ai-sales app, with bounded rollback-snapshot retention.
#
# Policy (established 2026-11-22 after a manual snapshot cleanup found ~9.9GB
# of accumulated .next.pre-*-live directories from past deploys):
#   - Keep the active build (.next).
#   - Keep exactly one previous, verified-good build as a rollback snapshot.
#   - Never remove the previous snapshot before the NEW build passes its
#     health check — if the health check fails, roll back to it instead.
#   - Only after a successful health check does this script delete the
#     OLDER snapshots, leaving just the one just taken (the new "previous
#     known-good build") plus the active .next.
#
# Usage: ./scripts/deploy.sh [label]
#   label defaults to a timestamp; it only affects the snapshot's folder name.

cd "$(dirname "$0")/.."  # repo app/ directory

LABEL="${1:-$(date +%Y%m%d-%H%M%S)}"
SNAPSHOT_DIR=".next.pre-${LABEL}-live"
HEALTH_URL="${HEALTH_URL:-https://sales.huanda.shop/}"
PM2_APP="${PM2_APP:-ai-sales}"
PM2_WORKER_APP="${PM2_WORKER_APP:-ai-sales-worker}"

if [ -d .next ]; then
  echo "Snapshotting current build -> ${SNAPSHOT_DIR}"
  cp -r .next "${SNAPSHOT_DIR}"
else
  echo "No existing .next build found — nothing to snapshot before this build."
fi

echo "Building..."
NODE_OPTIONS="--max-old-space-size=3072" /opt/node22/bin/node node_modules/.bin/next build

echo "Restarting ${PM2_APP}..."
pm2 restart "${PM2_APP}"

sleep 3
STATUS=$(curl -sS -o /dev/null -w "%{http_code}" "${HEALTH_URL}" || echo "000")
if [ "${STATUS}" != "302" ] && [ "${STATUS}" != "200" ]; then
  echo "HEALTH CHECK FAILED (HTTP ${STATUS})."
  if [ -d "${SNAPSHOT_DIR}" ]; then
    echo "Rolling back to the pre-deploy snapshot..."
    rm -rf .next
    mv "${SNAPSHOT_DIR}" .next
    pm2 restart "${PM2_APP}"
  fi
  echo "Rolled back. Deploy aborted — investigate before retrying."
  exit 1
fi

echo "Health check OK (HTTP ${STATUS})."

echo "Restarting ${PM2_WORKER_APP} (picks up any job-pipeline code changes)..."
pm2 restart "${PM2_WORKER_APP}"

pm2 save

echo "Cleaning up older rollback snapshots (keeping only ${SNAPSHOT_DIR})..."
for d in .next.pre-*; do
  [ -d "$d" ] || continue
  [ "$d" = "${SNAPSHOT_DIR}" ] && continue
  echo "  removing $d"
  rm -rf "$d"
done

echo "Deploy complete. Rollback snapshot retained: ${SNAPSHOT_DIR}"
