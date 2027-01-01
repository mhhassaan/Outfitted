#!/usr/bin/env bash
# Shared helpers for the scripts in scripts/db. Source it; do not run it.
# shellcheck shell=bash

DB_SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DB_SCRIPTS_DIR/../.." && pwd)"

# Load KEY=VALUE pairs from .env without evaluating them as shell code (URLs contain & and ?).
# Variables already present in the environment win over the file.
load_env() {
  local file="${1:-$REPO_ROOT/.env}" line key val
  [ -f "$file" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) continue ;; esac
    key="${line%%=*}"; val="${line#*=}"
    key="${key#export }"; key="${key// /}"
    case "$key" in [A-Za-z_]*) ;; *) continue ;; esac
    # strip one pair of surrounding quotes
    case "$val" in \"*\") val="${val#\"}"; val="${val%\"}" ;; \'*\') val="${val#\'}"; val="${val%\'}" ;; esac
    if [ -z "${!key+x}" ]; then
      export "$key=$val"
    elif [ "${!key}" != "$val" ]; then
      # A shell variable or a Codespaces secret hides the .env value. Never print the value: it holds a password.
      case "$key" in DATABASE_*|SEED_MODE|NODE_ENV) echo "note: $key is already set in the shell and differs from $file; the shell value is used (unset $key to use the file)" >&2 ;; esac
    fi
  done < "$file"
}

die() { echo "error: $*" >&2; exit 1; }

need_cmd() { command -v "$1" >/dev/null 2>&1 || die "'$1' is required but not installed"; }

# url_part <url> <user|password|host|port|database|query-param:NAME>
# Percent-decoded component of a database URL.
url_part() {
  node -e '
    const [u, what] = process.argv.slice(1);
    const url = new URL(u);
    const d = decodeURIComponent;
    const v = { user: d(url.username), password: d(url.password), host: url.hostname,
                port: url.port || "5432", database: d(url.pathname.replace(/^\//, "")) };
    process.stdout.write(what.startsWith("param:") ? (url.searchParams.get(what.slice(6)) ?? "") : v[what]);
  ' "$1" "$2"
}

# libpq_url <prisma-url>: drop the query parameters only Prisma understands (schema, pgbouncer, ...)
# so psql accepts the URL. sslmode, connect_timeout etc. are kept.
libpq_url() {
  node -e '
    const url = new URL(process.argv[1]);
    for (const p of ["schema","pgbouncer","connection_limit","pool_timeout","socket_timeout","statement_cache_size","pgbouncer_mode"]) url.searchParams.delete(p);
    process.stdout.write(url.toString());
  ' "$1"
}

# psql_as <prisma-url> [psql args...]: run psql against a Prisma-style URL, stop on first error.
psql_as() {
  local url="$1"; shift
  psql "$(libpq_url "$url")" -X -v ON_ERROR_STOP=1 "$@"
}

is_neon_url() { case "$1" in *.neon.tech*|*.neon.build*) return 0 ;; *) return 1 ;; esac; }
