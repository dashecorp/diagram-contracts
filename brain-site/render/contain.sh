#!/usr/bin/env bash
# Runs the diagram renderer contained (condition 4 of the Mermaid security review): as nobody, with no-new-privs, in a
# new network namespace whose only interface is a loopback that is down, with an empty environment but PATH, HOME and
# PUPPETEER_EXECUTABLE_PATH. Before the command runs, it proves each of these, and that the folder it names as
# read-only cannot be written and sudo no longer works. GitHub's Ubuntu runners give sudo without a password.
# Run: render/contain.sh <home folder, owned by nobody> <read-only folder> <command> [args...]
set -euo pipefail
home="$1" ro="$2"
shift 2
test -x "${PUPPETEER_EXECUTABLE_PATH:?}"
exec sudo unshare --net -- setpriv --reuid=nobody --regid=nogroup --clear-groups --no-new-privs -- \
  env -i PATH="$PATH" HOME="$home" PUPPETEER_EXECUTABLE_PATH="$PUPPETEER_EXECUTABLE_PATH" \
  bash --noprofile --norc -euo pipefail -c '
  ro="$1"; shift
  test "$(id -un)" = nobody || { echo "contain: not running as nobody" >&2; exit 1; }
  grep -Eq "^NoNewPrivs:[[:space:]]+1$" /proc/self/status || { echo "contain: no-new-privs is off" >&2; exit 1; }
  if ! node -e "require(\"dns\").lookup(\"registry.npmjs.org\", (e) => process.exit(e ? 0 : 1))"; then
    echo "contain: registry.npmjs.org resolved, so the network is reachable" >&2; exit 1
  fi
  if node -e "require(\"net\").connect(443, \"1.1.1.1\").on(\"connect\", () => process.exit(0)).on(\"error\", () => process.exit(1))"; then
    echo "contain: a connection to 1.1.1.1 opened" >&2; exit 1
  fi
  if find "$ro" -writable -print -quit | grep -q .; then echo "contain: $ro holds something nobody can write" >&2; exit 1; fi
  if sudo -n true 2>/dev/null; then echo "contain: sudo works" >&2; exit 1; fi
  echo "contain: nobody, no-new-privs, no network, $ro read-only, no sudo"
  exec "$@"' contain "$ro" "$@"
