#!/usr/bin/env bash
# Runs a command with no network, as the calling user (kit/site, B14, #84; condition 7 of the Quartz 5.1.0 security review: the build
# step runs with no network). GitHub's Ubuntu runners give sudo without a password. `unshare --net` starts the command
# in a new network namespace that has only a loopback that is down. A DNS lookup is tried first and must fail.
# Run: kit/site/lib/offline.sh <command> [args...]
set -euo pipefail
user="$(id -un)"
exec sudo unshare --net -- sudo -u "$user" env PATH="$PATH" HOME="$HOME" CI="${CI:-}" bash -c '
  if ! node -e "require(\"dns\").lookup(\"registry.npmjs.org\", (e) => process.exit(e ? 0 : 1))"; then
    echo "offline: registry.npmjs.org resolved, so the network is reachable" >&2
    exit 1
  fi
  echo "offline: no network in this namespace"
  exec "$@"' offline "$@"
