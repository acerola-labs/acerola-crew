#!/bin/sh
# One-shot setup of the Garage node, safe to run on every `docker compose up`: it only does what is still missing.
#   1. the node gets a role in the cluster layout (a fresh node has none, and without one it stores nothing);
#   2. the S3 key the app uses is imported (fixed id and secret, so the app and this script agree on them);
#   3. the bucket exists and the key may read and write it.
# Everything it needs comes from the environment (compose.yml). The `garage` command talks to the daemon over RPC.
set -eu

: "${CREW_S3_ACCESS_KEY:?CREW_S3_ACCESS_KEY is required}"
: "${CREW_S3_SECRET_KEY:?CREW_S3_SECRET_KEY is required}"
BUCKET="${CREW_S3_BUCKET:-crew}"
KEY_NAME="crew"

echo "garage-init: waiting for the node"
tries=0
until garage status >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -gt 60 ]; then
    echo "garage-init: the node did not come up" >&2
    exit 1
  fi
  sleep 1
done

# 1. Layout. `layout show` lists the roles; a node with no role is "NO ROLE ASSIGNED" in `garage status`.
if garage status 2>/dev/null | grep -q "NO ROLE ASSIGNED"; then
  node_id="$(garage node id -q | cut -d@ -f1)"
  echo "garage-init: assigning a role to node ${node_id%"${node_id#????????}"}…"
  garage layout assign -z dc1 -c 1GB "$node_id"
  version="$(garage layout show | sed -n 's/^Current cluster layout version: \([0-9][0-9]*\).*/\1/p' | head -n 1)"
  garage layout apply --version "$(( ${version:-0} + 1 ))"
else
  echo "garage-init: the node already has a role"
fi

# 2. Key. `key info` fails when the key is unknown.
if garage key info "$CREW_S3_ACCESS_KEY" >/dev/null 2>&1; then
  echo "garage-init: the key already exists"
else
  echo "garage-init: importing the key"
  garage key import --yes -n "$KEY_NAME" "$CREW_S3_ACCESS_KEY" "$CREW_S3_SECRET_KEY"
fi

# 3. Bucket and permissions (allow is idempotent).
if garage bucket info "$BUCKET" >/dev/null 2>&1; then
  echo "garage-init: the bucket '$BUCKET' already exists"
else
  echo "garage-init: creating the bucket '$BUCKET'"
  garage bucket create "$BUCKET"
fi
garage bucket allow --read --write --owner "$BUCKET" --key "$CREW_S3_ACCESS_KEY"

echo "garage-init: done"
