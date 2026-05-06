#!/bin/bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
PRIVATE_REPO_ROOT="${LABBOOK_PRIVATE_ROOT:-${HOME}/BenchOS_config}"
DEFAULT_ENV_FILE="${PRIVATE_REPO_ROOT}/config/server.env"

cd "${SERVER_DIR}"

if [ ! -f "${SERVER_DIR}/dist/index.js" ]; then
  echo "dist/index.js is missing. Run 'npm run build' in ${SERVER_DIR} first." >&2
  exit 1
fi

if [ -z "${LABBOOK_ENV_FILE:-}" ] && [ -f "${DEFAULT_ENV_FILE}" ]; then
  export LABBOOK_ENV_FILE="${DEFAULT_ENV_FILE}"
fi

exec node dist/index.js
