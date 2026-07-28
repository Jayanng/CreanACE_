#!/usr/bin/env bash
# scripts/start-dev.sh — fully detach `pnpm dev` into PID-1 ancestry so it
# survives any parent shell exit (CI runners, agent basher timeouts, codespaces
# without tmux). Subcommands: start | stop | restart | status | logs.
#
# Architecture:
#   $0 start ──┐
#             │  fork #1  (setsid + new session + close stdio)
#             ▼
#   $0 __daemon_step1__ ──┐
#                        │  fork #2 (grandchild adopted by PID 1)
#                        ▼
#   $0 __daemon_step2__ ──► write pidfile → exec pnpm dev → log to logs/dev-detached.log
#
# State lives in ./logs/ (gitignored): dev-detached.pid + dev-detached.log.
set -eu

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$DIR/logs"
PID_FILE="$LOG_DIR/dev-detached.pid"
LOG_FILE="$LOG_DIR/dev-detached.log"
LOCK_DIR="$LOG_DIR/dev-detached.lock"
LOCK_STALE_SECS=30

# Portable port-listening probe. Tries multiple tools in order of preference so
# it works on any environment (the codespace here has neither `nc` nor `lsof`,
# so we MUST fall through to /proc/net/tcp or curl). Returns 0 if the port is
# bound, 1 otherwise.
is_port_in_use() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | grep -q ":$port " && return 0
  fi
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN -P -n >/dev/null 2>&1 && return 0
  fi
  if [ -f /proc/net/tcp ]; then
    local hex_port
    hex_port=$(printf '%04X' "$port")
    # /proc/net/tcp format: "  sl  local_address:hex_port  rem_address  st"
    # State 0A = LISTEN. Match the hex port column.
    grep -E ":$hex_port [0-9A-F]+:[0-9A-F]+ 0A " /proc/net/tcp >/dev/null 2>&1 && return 0
  fi
  if command -v nc >/dev/null 2>&1; then
    nc -z 127.0.0.1 "$port" 2>/dev/null && return 0
  fi
  if command -v curl >/dev/null 2>&1; then
    curl -s --max-time 1 -o /dev/null "http://127.0.0.1:$port/" && return 0
  fi
  return 1
}

# ─────────────────────────────────────────────────────────────────────────────
# Daemon entry points (internal)
# ─────────────────────────────────────────────────────────────────────────────
if [ "${1:-}" = "__daemon_step1__" ]; then
  shift
  # First fork: setsid() puts us in a new session. Close stdin/stdout/stderr
  # so the parent has nothing to wait on.
  setsid "$0" __daemon_step2__ "$@" </dev/null >/dev/null 2>&1 &
  exit 0
fi

if [ "${1:-}" = "__daemon_step2__" ]; then
  shift
  # Second fork: this process is now adopted by PID 1, with no controlling tty
  # and no parent that can SIGHUP it. Capture daemon metadata + write the JSON
  # pidfile BEFORE exec, so the parent CLI's `stop` / `status` don't need to
  # re-run `ps` to rediscover PGID/command on every invocation.
  : > "$LOG_FILE"
  STEP2_PGID=$(ps -o pgid= -p $$ 2>/dev/null | tr -dc '0-9')
  STEP2_PGID=${STEP2_PGID:-$$}
  # Build pnpm filter dynamically. If :3001 is already bound (e.g., from an
  # earlier `pnpm dev:api` watcher still running), skip launching the API to
  # avoid EADDRINUSE. CRITICAL: no inner single quotes around the package
  # name — inside a double-quoted variable assignment, single quotes become
  # LITERAL characters that pnpm cannot match. Use bare `@cleanace/web`.
  API_FILTER=""
  if ! is_port_in_use 3001; then
    API_FILTER="--filter @cleanace/api"
  fi
  STEP2_CMD="pnpm --parallel --filter @cleanace/web ${API_FILTER} dev"
  STEP2_STARTED=$(date +%s)
  # Write JSON via heredoc (avoids jq dependency in the daemon startup path
  # AND avoids shell-escape ambiguity with printf %q vs JSON strings).
  cat > "$PID_FILE" <<EOF
{"pid":$$,"pgid":${STEP2_PGID},"started_at":${STEP2_STARTED},"command":"${STEP2_CMD}"}
EOF
  # Same-origin API is required when the browser is not on localhost (Codespaces,
  # gitpod, VS Code tunnels). Shells that `source .env` often export
  # NEXT_PUBLIC_API_URL=http://localhost:3001, and process env beats .env.local
  # → the wizard preflight fails with "failed to fetch". Clear the trap here.
  if [ -n "${CODESPACES:-}" ] || [ -n "${GITPOD_WORKSPACE_ID:-}" ] || [ -n "${CODESPACE_NAME:-}" ]; then
    export NEXT_PUBLIC_API_URL=
  elif [ "${NEXT_PUBLIC_API_URL:-}" = "http://localhost:3001" ] || \
       [ "${NEXT_PUBLIC_API_URL:-}" = "http://127.0.0.1:3001" ]; then
    # Safe default even outside Codespaces: empty = Next rewrites proxy.
    export NEXT_PUBLIC_API_URL=
  fi
  exec $STEP2_CMD </dev/null >>"$LOG_FILE" 2>&1
fi

# ─────────────────────────────────────────────────────────────────────────────
# Parent CLI
# ─────────────────────────────────────────────────────────────────────────────
mkdir -p "$LOG_DIR"

acquire_lock() {
  local waited=0
  while ! mkdir "$LOCK_DIR" 2>/dev/null; do
    # Stale-lock recovery: if a previous crash left the lock dir behind, age it out.
    if [ -d "$LOCK_DIR" ]; then
      local mtime
      mtime=$(stat -c %Y "$LOCK_DIR" 2>/dev/null || stat -f %m "$LOCK_DIR" 2>/dev/null || echo 0)
      if [ "${mtime:-0}" -gt 0 ]; then
        local age=$(( $(date +%s) - mtime ))
        if [ "$age" -gt "$LOCK_STALE_SECS" ]; then
          rm -rf "$LOCK_DIR"
          continue
        fi
      fi
    fi
    sleep 0.2
    waited=$((waited + 1))
    if [ "$waited" -gt 50 ]; then
      echo "✗ Could not acquire lock after 10s — stale lock at $LOCK_DIR" >&2
      return 1
    fi
  done
}

release_lock() { rm -rf "$LOCK_DIR"; }

# Module-level state populated by load_pid_meta. Empty if pidfile missing or
# unparseable. Empty META_PGID means "fall back to `ps -o pgid=`" — this
# preserves backward compatibility with legacy bare-integer pidfiles written
# by earlier versions of this script.
META_PID=""
META_PGID=""
META_STARTED_AT=""
META_COMMAND=""

# Load pidfile into META_* globals. Accepts:
#   1. New JSON:    {"pid":N,"pgid":N,"started_at":N,"command":"..."}
#   2. Legacy bare integer (backward compat for pidfiles written before the
#      JSON refactor).
# Uses jq if available, falls back to sed/regex parsing for POSIX portability.
load_pid_meta() {
  META_PID=""; META_PGID=""; META_STARTED_AT=""; META_COMMAND=""
  local content
  content=$(cat "$PID_FILE" 2>/dev/null) || return 1
  if [[ "$content" =~ ^\{ ]]; then
    if command -v jq >/dev/null 2>&1; then
      META_PID=$(printf '%s' "$content" | jq -r '.pid // empty' 2>/dev/null)
      META_PGID=$(printf '%s' "$content" | jq -r '.pgid // empty' 2>/dev/null)
      META_STARTED_AT=$(printf '%s' "$content" | jq -r '.started_at // empty' 2>/dev/null)
      META_COMMAND=$(printf '%s' "$content" | jq -r '.command // empty' 2>/dev/null)
    else
      # Sed/regex fallback (POSIX-only — no jq on minimal systems).
      META_PID=$(printf '%s' "$content" | sed -n 's/.*"pid"[[:space:]]*:[[:space:]]*\([0-9]\+\).*/\1/p')
      META_PGID=$(printf '%s' "$content" | sed -n 's/.*"pgid"[[:space:]]*:[[:space:]]*\([0-9]\+\).*/\1/p')
      META_STARTED_AT=$(printf '%s' "$content" | sed -n 's/.*"started_at"[[:space:]]*:[[:space:]]*\([0-9]\+\).*/\1/p')
      META_COMMAND=$(printf '%s' "$content" | sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
    fi
  else
    # Legacy bare-integer pidfile — preserve original read_pid semantics.
    META_PID=$(printf '%s' "$content" | tr -dc '0-9')
  fi
  [[ "$META_PID" =~ ^[0-9]+$ ]] && [ "$META_PID" -gt 0 ] || { META_PID=""; return 1; }
}

# Convenience getters — each call re-loads to keep semantics simple. Cheap
# (single cat + regex), avoids the need for explicit init sequencing.
read_pid()        { load_pid_meta 2>/dev/null; echo "$META_PID"; }

read_pgid() {
  load_pid_meta 2>/dev/null
  if [ -n "$META_PGID" ]; then echo "$META_PGID"; return; fi
  # Fallback: re-discover via ps (legacy pidfiles, or if jq parsing failed).
  if [ -n "$META_PID" ]; then
    ps -o pgid= -p "$META_PID" 2>/dev/null | tr -dc '0-9' | head -c 20
  else
    echo ""
  fi
}

read_started_at() { load_pid_meta 2>/dev/null; echo "$META_STARTED_AT"; }
read_command()    { load_pid_meta 2>/dev/null; echo "$META_COMMAND"; }

# check_status returns: running | stale | stopped
check_status() {
  local pid
  pid=$(read_pid)
  if [ -z "$pid" ]; then echo "stopped"; return; fi
  if kill -0 "$pid" 2>/dev/null; then echo "running"; return; fi
  echo "stale"
}

cmd_start() {
  acquire_lock || return 1
  # Defensive: ensure lock is released on any exit path.
  trap 'release_lock' EXIT INT TERM

  local status
  status=$(check_status)

  if [ "$status" = "running" ]; then
    echo "✓ Already running (PID: $(read_pid))"
    release_lock; trap - EXIT INT TERM
    return 0
  fi
  if [ "$status" = "stale" ]; then
    echo "→ Found stale PID file (PID $(read_pid) is dead). Cleaning up."
    rm -f "$PID_FILE"
  fi

  echo "→ Starting detached pnpm dev..."
  "$0" __daemon_step1__

  # Poll until: (a) daemon PID is alive AND (b) :3000 (web) is listening,
  # OR (c) daemon dies (fast-fail with log tail). Next.js can take 10-20s
  # to compile on first boot, so budget 40 iterations * 0.5s = 20s.
  # The PID-liveness check alone is insufficient — the bash wrapper briefly
  # survives even when pnpm's filter mismatch causes immediate exit, so we
  # also probe :3000 to confirm pnpm dev actually bootstrapped both servers.
  local poll_iters=40
  local polled_pid=""
  local i
  for i in $(seq 1 $poll_iters); do
    local cur_status
    cur_status=$(check_status)
    # Fast-fail ONLY on "stale" — pidfile present but process dead is a real
    # failure (filter mismatch, EADDRINUSE, etc.). "stopped" simply means the
    # pidfile hasn't been written yet (daemon still forking) — keep waiting.
    if [ "$cur_status" = "stale" ]; then
      break
    fi
    # Verify ALL WAIT_FOR_PORTS are listening once daemon is running
    # (defense against pnpm wrapper alive but pnpm dev failed to bootstrap).
    if [ "$cur_status" = "running" ]; then
      local all_bound=true OIFS="$IFS" port
      local -a ports
      IFS=',' read -ra ports <<< "$WAIT_FOR_PORTS"
      IFS="$OIFS"
      for port in "${ports[@]}"; do
        port="${port// /}"  # trim any whitespace
        [ -z "$port" ] && continue
        if ! is_port_in_use "$port"; then
          all_bound=false
          break
        fi
      done
      if [ "$all_bound" = "true" ]; then
        polled_pid=$(read_pid)
        break
      fi
    fi
    sleep 0.5
  done

  if [ -n "$polled_pid" ]; then
    echo "✓ Started (PID: $polled_pid, came up in ~$((i * 5 / 10)).$((i * 5 % 10))s, ports [$WAIT_FOR_PORTS] bound). Logs: $LOG_FILE"
    echo "  Use '$0 status' to check, '$0 logs' to tail, '$0 stop' to kill."
  else
    local final_status
    final_status=$(check_status)
    echo "✗ Failed to start (status: $final_status after ~$((i * 5 / 10)).$((i * 5 % 10))s)."
    if [ -f "$LOG_FILE" ]; then
      echo "Last logs from $LOG_FILE:"
      tail -n 10 "$LOG_FILE" | sed 's/^/    /'
    fi
    release_lock; trap - EXIT INT TERM
    return 1
  fi

  release_lock
  trap - EXIT INT TERM
}

cmd_stop() {
  acquire_lock || return 1
  trap 'release_lock' EXIT INT TERM

  local pid status
  pid=$(read_pid)
  status=$(check_status)

  if [ "$status" = "stopped" ]; then
    echo "→ Not running."
    release_lock; trap - EXIT INT TERM
    return 0
  fi
  if [ "$status" = "stale" ]; then
    echo "→ Stale PID file. Cleaning up."
    rm -f "$PID_FILE"
    release_lock; trap - EXIT INT TERM
    return 0
  fi

  local pgid
  pgid=$(read_pgid)
  echo "→ Stopping (PID $pid, PGID $pgid)..."

  # SIGTERM the whole process group (pnpm + Nest + Next workers).
  kill -TERM "-$pgid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true

  local timeout=10
  while kill -0 "$pid" 2>/dev/null; do
    sleep 1
    timeout=$((timeout - 1))
    if [ "$timeout" -le 0 ]; then
      echo "→ Graceful shutdown timed out. Force-killing PGID $pgid..."
      kill -KILL "-$pgid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
      break
    fi
  done

  rm -f "$PID_FILE"
  echo "✓ Stopped."
  release_lock; trap - EXIT INT TERM
}

cmd_status() {
  # Initialize all locals explicitly — some bash versions under `set -u` don't
  # auto-init multi-declared locals, which would error on the `${var:-}`
  # default-expansion reads below.
  local pid="" pgid="" status="" started="" started_human="" cmd=""
  pid=$(read_pid)
  pgid=$(read_pgid)
  status=$(check_status)
  started=$(read_started_at)
  cmd=$(read_command)

  # Format started_at as human-readable timestamp (cross-platform: GNU
  # date -d vs BSD date -r).
  if [ -n "$started" ] && [ "$started" -gt 0 ] 2>/dev/null; then
    started_human=$(date -d "@$started" '+%Y-%m-%d %H:%M:%S %Z' 2>/dev/null \
      || date -r "$started" '+%Y-%m-%d %H:%M:%S %Z' 2>/dev/null \
      || echo "$started")
  fi

  case "$status" in
    running)
      echo "● running   pid=$pid   pgid=$pgid"
      [ -n "${started_human:-}" ] && echo "             started=$started_human"
      [ -n "${cmd:-}" ]            && echo "             cmd: $cmd"
      exit 0
      ;;
    stale)
      echo "○ stale     pid=$pid   (process dead, pidfile remains)"
      [ -n "${started_human:-}" ] && echo "             started=$started_human"
      [ -n "${cmd:-}" ]            && echo "             cmd: $cmd"
      exit 1
      ;;
    stopped)
      echo "○ stopped"
      exit 1
      ;;
  esac
}

cmd_logs() {
  if [ ! -f "$LOG_FILE" ]; then
    echo "✗ No log file at $LOG_FILE — start the daemon first."
    return 1
  fi
  echo "→ Tailing $LOG_FILE (Ctrl-C to exit)..."
  tail -n 50 -f "$LOG_FILE"
}

cmd_restart() {
  cmd_stop
  sleep 1
  cmd_start
}

usage() {
  cat <<EOF
Usage: $0 {start|stop|restart|status|logs} [flags]

Subcommands:
  start    — fully detach pnpm dev into PID-1 ancestry (double-fork + setsid)
  stop     — SIGTERM the process group, wait 10s, then SIGKILL
  restart  — stop then start
  status   — report running | stale | stopped with PID + PGID
  logs     — tail -f the daemon log

Flags:
  --wait-for-ports=<PORTS>   Comma-separated list of ports. Default: 3000.
                              e.g. --wait-for-ports=3000,3001 polls both web + api
                              Useful for CI scripts that need all ports bound
                              before proceeding.

Environment:
  WAIT_FOR_PORTS             Same as --wait-for-ports. Env wins if flag not given.

State: $LOG_DIR/{dev-detached.pid,dev-detached.log,dev-detached.lock}
EOF
  exit 1
}

# WAIT_FOR_PORTS — CLI flag for ports the daemon must confirm bound before
# reporting "Started". Default: 3000 (web only). Override via
# `--wait-for-ports 3000,3001` (or `--wait-for-ports=3000,3001`) or by
# setting WAIT_FOR_PORTS=3000,3001 in the environment. Useful for CI scripts
# that need both API + web ready before proceeding.
WAIT_FOR_PORTS="${WAIT_FOR_PORTS:-3000}"
REMAINING_ARGS=()

parse_args() {
  REMAINING_ARGS=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --wait-for-ports)
        [ $# -ge 2 ] || { echo "✗ --wait-for-ports requires a value (e.g. 3000,3001)" >&2; exit 1; }
        WAIT_FOR_PORTS="$2"
        shift 2
        ;;
      --wait-for-ports=*)
        WAIT_FOR_PORTS="${1#--wait-for-ports=}"
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      --)
        shift
        while [ $# -gt 0 ]; do REMAINING_ARGS+=("$1"); shift; done
        break
        ;;
      -*)
        echo "✗ Unknown flag: $1 (try --help)" >&2
        exit 1
        ;;
      *)
        REMAINING_ARGS+=("$1")
        shift
        ;;
    esac
  done
}

parse_args "$@"
SUBCMD="${REMAINING_ARGS[0]:-}"
case "$SUBCMD" in
  start)   cmd_start ;;
  stop)    cmd_stop ;;
  restart) cmd_restart ;;
  status)  cmd_status ;;
  logs)    cmd_logs ;;
  ""|"-h"|"--help") usage ;;
  *)       usage ;;
esac
