#!/usr/bin/env bash
# tools/ci/check.sh: run locally what GitHub CI runs on every push (.github/workflows/ci.yml and pages.yml).
#
# CI on GitHub must always be green: run this before every push, and never push while it fails.
#
# Usage: tools/ci/check.sh [--ref <rev>] [--tree <dir>] [--jobs <n>]
#   (default)     check the committed tree at HEAD (what a push sends), exported to a scratch dir like a CI checkout
#   --ref <rev>   check another commit instead of HEAD
#   --tree <dir>  check an already exported tree in place (tools/publish/sync-public.sh checks its stage this way);
#                 the tree is never modified (the build runs in a copy; a test that writes into it fails the check)
#   --jobs <n>    processes at once (the build and the unit shards; default 4, the dev host is shared)
#
# The steps are the workflows' own commands, with the runners' TZ=UTC and CI=true:
#   web-build + Pages build: npm ci; npm run build; tools/ci/check-site.sh dist   (in a copy-on-write scratch copy)
#   unit-tests:              node tests/unit/run.mjs --shard=i/N for i = 1..N    (no node_modules, like the CI job)
# Node: the major in the workflows' `node-version`. When `node` on PATH is another major, CI_NODE=/path/to/bin/node or
# an installed n / nvm / fnm version of that major is used; with none, the check fails (a green run on another Node
# proves little). About 5 minutes on the dev host. Exit status 0 only when every step passed; failures are printed.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
REF=HEAD
TREE=
JOBS=4
while [ $# -gt 0 ]; do
  case "$1" in
    --ref) REF="$2"; shift ;;
    --tree) TREE="$2"; shift ;;
    --jobs) JOBS="$2"; shift ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
[ "$JOBS" -ge 1 ] 2>/dev/null || { echo "--jobs wants a number >= 1" >&2; exit 2; }

log() { printf '[ci-check] %s\n' "$*"; }
SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/ci-check.XXXXXX")"
PIDS=()
cleanup() {
  for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done
  rm -rf "$SCRATCH"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
LOGS="$SCRATCH/logs"; mkdir -p "$LOGS"

# ---- the tree under test ------------------------------------------------------------------------------------------
if [ -n "$TREE" ]; then
  TREE="$(cd "$TREE" && pwd)" || exit 2
  log "tree $TREE"
else
  sha="$(git -C "$REPO" rev-parse --short "$REF")" || exit 2
  log "exporting $REF ($sha) like a CI checkout"
  mkdir -p "$SCRATCH/tree"
  git -C "$REPO" archive --format=tar "$REF" | tar -x -C "$SCRATCH/tree" || { echo "export failed" >&2; exit 2; }
  TREE="$SCRATCH/tree"
fi
WF="$TREE/.github/workflows"
[ -f "$WF/ci.yml" ] || { echo "no $WF/ci.yml in the tree under test" >&2; exit 2; }

# ---- Node: the workflows' major ---------------------------------------------------------------------------------------
majors="$(grep -hoE 'node-version:[[:space:]]*["'\'']?[0-9]+' "$WF"/*.yml | grep -oE '[0-9]+$' | sort -u)"
[ "$(printf '%s\n' "$majors" | grep -c .)" -eq 1 ] || { echo "the workflows name Node majors '${majors//$'\n'/ }' (want exactly one)" >&2; exit 2; }
want="$majors"
major_of() { "$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null; }
NODE=
for cand in "${CI_NODE:-}" "$(command -v node || true)" /usr/local/n/versions/node/"$want".*/bin/node \
            "$HOME"/.nvm/versions/node/v"$want".*/bin/node "$HOME"/.local/share/fnm/node-versions/v"$want".*/installation/bin/node; do
  [ -n "$cand" ] && [ -x "$cand" ] || continue
  if [ "$(major_of "$cand")" = "$want" ]; then NODE="$cand"; break; fi
  [ -n "${CI_NODE:-}" ] && [ "$cand" = "$CI_NODE" ] && { echo "CI_NODE=$CI_NODE is Node $(major_of "$cand"), the workflows run Node $want" >&2; exit 3; }
done
[ -n "$NODE" ] || { echo "the workflows run Node $want and no Node $want was found (node on PATH: $(node --version 2>/dev/null || echo none)); install it or set CI_NODE=/path/to/bin/node" >&2; exit 3; }
export PATH="$(dirname "$NODE"):$PATH"   # npm and every `node` below run on that Node
export TZ=UTC CI=true LANG=C.UTF-8
unset NODE_OPTIONS
SHARDS="$(grep -oE -- '--shard=\$\{\{ *matrix\.shard *\}\}/[0-9]+' "$WF/ci.yml" | grep -oE '[0-9]+$' | head -1)"
SHARDS="${SHARDS:-4}"
log "node $("$NODE" --version) (workflows: $want), npm $(npm --version 2>/dev/null), $SHARDS unit shards, $JOBS jobs at once"

# ---- the jobs ---------------------------------------------------------------------------------------------------------
task_build() {
  local B="$SCRATCH/build"
  cp -a --reflink=auto "$TREE/." "$B" && rm -rf "$B/node_modules" "$B/dist" && cd "$B" || return 1
  local site="$B/tools/ci/check-site.sh"; [ -f "$site" ] || site="$HERE/check-site.sh"
  { npm ci --no-audit --no-fund --prefer-offline || { echo "npm ci failed; retrying once"; sleep 10; npm ci --no-audit --no-fund; }; } &&
    npm run build && bash "$site" dist && echo "dist bytes: $(du -sb dist | cut -f1)"
}
task_unit() { cd "$TREE" && node tests/unit/run.mjs --shard="$1/$SHARDS"; }

MARK="$SCRATCH/.mark"; touch "$MARK"
TO=timeout; command -v timeout >/dev/null || TO=
declare -A NAME_OF START_OF
start() { # name, minutes, cmd...
  local name="$1" min="$2"; shift 2
  ( if [ -n "$TO" ]; then export -f "$1"; export SCRATCH TREE HERE SHARDS; exec $TO --kill-after=30 "${min}m" bash -c '"$@"' _ "$@"; else "$@"; fi ) >"$LOGS/$name.log" 2>&1 &
  PIDS+=("$!"); NAME_OF[$!]="$name"; START_OF[$name]=$SECONDS
}
declare -A STATUS
running=()
reap() { # wait until one job of `running` ends
  while :; do
    local i p
    for i in "${!running[@]}"; do
      p="${running[$i]}"
      if ! kill -0 "$p" 2>/dev/null; then
        wait "$p"; STATUS[${NAME_OF[$p]}]=$?
        local n="${NAME_OF[$p]}" dt=$((SECONDS - START_OF[${NAME_OF[$p]}]))
        local what="exit ${STATUS[$n]}"
        [ "${STATUS[$n]}" = 124 ] && what="timed out"
        case "$n" in
          build) [ "${STATUS[$n]}" = 0 ] && what="$(numfmt --to=si --suffix=B "$(grep -oE '^dist bytes: [0-9]+' "$LOGS/$n.log" | grep -oE '[0-9]+$' || echo 0)" 2>/dev/null) dist" ;;
          unit*) s="$(grep -E '^unit( \[shard [0-9/]+\])?: ' "$LOGS/$n.log" | tail -1)"; [ -n "$s" ] && what="${s#*: }"; [ -n "$s" ] && [ "${STATUS[$n]}" != 0 ] && what="$what (exit ${STATUS[$n]})" ;;
        esac
        log "$([ "${STATUS[$n]}" = 0 ] && echo 'ok  ' || echo 'FAIL') $n: $what, ${dt} s"
        unset 'running[i]'; running=("${running[@]}")
        return
      fi
    done
    sleep 1
  done
}
queue=(build); for i in $(seq 1 "$SHARDS"); do queue+=("unit$i"); done
for name in "${queue[@]}"; do
  while [ "${#running[@]}" -ge "$JOBS" ]; do reap; done
  case "$name" in
    build) start build 15 task_build ;;
    unit*) start "$name" 25 task_unit "${name#unit}" ;;
  esac
  running+=("${PIDS[-1]}")
done
while [ "${#running[@]}" -gt 0 ]; do reap; done

# ---- verdict ----------------------------------------------------------------------------------------------------------
FAIL=0
for name in "${queue[@]}"; do
  [ "${STATUS[$name]}" = 0 ] && continue
  FAIL=1
  echo "----- $name failed (exit ${STATUS[$name]}) -----" >&2
  if [ "$name" = build ]; then tail -n 40 "$LOGS/$name.log" >&2
  else
    grep -E -A5 '^  FAIL ' "$LOGS/$name.log" | head -n 120 >&2
    grep -qE '^  FAIL ' "$LOGS/$name.log" || tail -n 30 "$LOGS/$name.log" >&2
  fi
done
changed="$(find "$TREE" -type f -newer "$MARK" -not -path "$SCRATCH/build/*" -not -path "$LOGS/*" -not -path "$MARK" -print 2>/dev/null | head -n 5)"
if [ -n "$changed" ]; then FAIL=1; echo "----- the checks wrote into the tree under test: -----" >&2; echo "$changed" >&2; fi
if [ "$FAIL" = 0 ]; then log "all green (${SECONDS} s)"; exit 0; fi
KEEP="${TMPDIR:-/tmp}/ci-check-logs.$(date +%Y%m%d-%H%M%S)"; cp -r "$LOGS" "$KEEP"
log "FAILED (${SECONDS} s); full logs in $KEEP"
exit 1
