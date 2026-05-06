#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKUP_ROOT="${BACKUP_ROOT:-$PROJECT_DIR/.daily-backups}"
KEEP_COUNT="${KEEP_COUNT:-28}"
BACKUP_USE_LINK_DEST="${BACKUP_USE_LINK_DEST:-0}"
TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
SNAPSHOT_DIR="${BACKUP_ROOT}/${TIMESTAMP}"
STAGING_DIR="${BACKUP_ROOT}/.partial-${TIMESTAMP}"
LATEST_LINK="${BACKUP_ROOT}/latest"
ENV_FILE_DEFAULT="${PROJECT_DIR}/server/.env"
ENV_FILE="${LABBOOK_ENV_FILE:-$ENV_FILE_DEFAULT}"
LOCK_DIR="${BACKUP_ROOT}/.backup.lock"

resolve_path() {
  local raw="$1"
  local base_dir="${2:-$PROJECT_DIR}"
  if [[ -z "$raw" ]]; then
    return 0
  fi
  if [[ "$raw" == "~" ]]; then
    printf '%s\n' "$HOME"
    return 0
  fi
  if [[ "$raw" == ~/* ]]; then
    printf '%s\n' "$HOME/${raw#~/}"
    return 0
  fi
  if [[ "$raw" = /* ]]; then
    printf '%s\n' "$raw"
    return 0
  fi
  printf '%s\n' "$(cd "$base_dir" && pwd)/$raw"
}

load_env_file() {
  local file_path="$1"
  [[ -f "$file_path" ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    local trimmed="${line#"${line%%[![:space:]]*}"}"
    [[ -z "$trimmed" || "${trimmed:0:1}" == "#" || "$trimmed" != *=* ]] && continue
    local key="${trimmed%%=*}"
    local value="${trimmed#*=}"
    value="${value%\"}"
    value="${value#\"}"
    value="${value%\'}"
    value="${value#\'}"
    if [[ -z "${!key:-}" ]]; then
      export "$key=$value"
    fi
  done < "$file_path"
}

mkdir -p "$BACKUP_ROOT"
load_env_file "$ENV_FILE"
ulimit -n 8192 >/dev/null 2>&1 || ulimit -n 4096 >/dev/null 2>&1 || true

if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  echo "ERROR: Another backup job appears to be running or a stale lock exists: $LOCK_DIR" >&2
  exit 1
fi

SOURCE_ROOT_DATA_DIR="$PROJECT_DIR/data"
SOURCE_RUNTIME_DATA_DIR="$(resolve_path "${LABBOOK_DATA_DIR:-$PROJECT_DIR/server/data}" "$(dirname "$ENV_FILE")")"
SOURCE_DB_PATH="$(resolve_path "${LABBOOK_DB_PATH:-$SOURCE_RUNTIME_DATA_DIR/labbook.db}" "$(dirname "$ENV_FILE")")"
SOURCE_UPLOADS_DIR="$(resolve_path "${LABBOOK_UPLOADS_DIR:-$SOURCE_RUNTIME_DATA_DIR/uploads}" "$(dirname "$ENV_FILE")")"
SOURCE_CALENDAR_DATA_DIR="$(resolve_path "${CALENDAR_DATA_DIR:-$PROJECT_DIR/lab_calendar/data}" "$(dirname "$ENV_FILE")")"

SNAPSHOT_ROOT_DATA_DIR="$STAGING_DIR/data"
SNAPSHOT_RUNTIME_DATA_DIR="$STAGING_DIR/server/data"
SNAPSHOT_CALENDAR_DATA_DIR="$STAGING_DIR/lab_calendar/data"
SNAPSHOT_DB_EXPORT_PATH="$SNAPSHOT_RUNTIME_DATA_DIR/labbook.db.sqlite3-backup"
MANIFEST_PATH="$STAGING_DIR/BACKUP_MANIFEST.txt"

cleanup_staging() {
  if [[ -d "$STAGING_DIR" ]]; then
    rm -rf "$STAGING_DIR"
  fi
  rmdir "$LOCK_DIR" 2>/dev/null || true
}
trap cleanup_staging INT TERM ERR EXIT

RSYNC_ARGS=(
  -a
  --delete
  --exclude='.daily-backups/'
  --exclude='.git/'
  --exclude='data/'
  --exclude='server/data/'
  --exclude='lab_calendar/data/'
  --exclude='client/node_modules/'
  --exclude='server/node_modules/'
  --exclude='client/dist/'
  --exclude='server/dist/'
  --exclude='test-results/'
  --exclude='*.log'
  --exclude='*.pid'
)

PREVIOUS_SNAPSHOT=""
if [[ "$BACKUP_USE_LINK_DEST" == "1" && -L "$LATEST_LINK" ]]; then
  PREVIOUS_SNAPSHOT="$(readlink "$LATEST_LINK")"
  if [[ -d "$PREVIOUS_SNAPSHOT" ]]; then
    RSYNC_ARGS+=("--link-dest=$PREVIOUS_SNAPSHOT")
  fi
fi

mkdir -p "$STAGING_DIR"
rsync "${RSYNC_ARGS[@]}" "$PROJECT_DIR/" "$STAGING_DIR/"

mkdir -p "$SNAPSHOT_ROOT_DATA_DIR" "$SNAPSHOT_RUNTIME_DATA_DIR" "$SNAPSHOT_CALENDAR_DATA_DIR"

if [[ -d "$SOURCE_ROOT_DATA_DIR" ]]; then
  rsync -a --delete "$SOURCE_ROOT_DATA_DIR/" "$SNAPSHOT_ROOT_DATA_DIR/"
fi

if [[ -d "$SOURCE_RUNTIME_DATA_DIR" ]]; then
  rsync -a --delete --exclude='labbook.db' --exclude='labbook.db-wal' --exclude='labbook.db-shm' \
    "$SOURCE_RUNTIME_DATA_DIR/" "$SNAPSHOT_RUNTIME_DATA_DIR/"
fi

if [[ -d "$SOURCE_CALENDAR_DATA_DIR" ]]; then
  rsync -a --delete "$SOURCE_CALENDAR_DATA_DIR/" "$SNAPSHOT_CALENDAR_DATA_DIR/"
fi

if [[ -f "$SOURCE_DB_PATH" ]]; then
  mkdir -p "$(dirname "$SNAPSHOT_DB_EXPORT_PATH")"
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$SOURCE_DB_PATH" ".timeout 5000" ".backup '$SNAPSHOT_DB_EXPORT_PATH'"
  else
    cp -a "$SOURCE_DB_PATH" "$SNAPSHOT_DB_EXPORT_PATH"
  fi
fi

{
  echo "timestamp=$TIMESTAMP"
  echo "project_dir=$PROJECT_DIR"
  echo "env_file=$ENV_FILE"
  echo "root_data_dir=$SOURCE_ROOT_DATA_DIR"
  echo "runtime_data_dir=$SOURCE_RUNTIME_DATA_DIR"
  echo "db_path=$SOURCE_DB_PATH"
  echo "uploads_dir=$SOURCE_UPLOADS_DIR"
  echo "calendar_data_dir=$SOURCE_CALENDAR_DATA_DIR"
  echo "link_dest_enabled=$BACKUP_USE_LINK_DEST"
  echo "previous_snapshot=$PREVIOUS_SNAPSHOT"
  if command -v git >/dev/null 2>&1; then
    echo "git_head=$(git -C "$PROJECT_DIR" rev-parse HEAD 2>/dev/null || true)"
    echo "git_status_dirty=$(git -C "$PROJECT_DIR" status --porcelain 2>/dev/null | wc -l | tr -d ' ')"
  fi
} > "$MANIFEST_PATH"

if [[ -f "$SOURCE_DB_PATH" && ! -f "$SNAPSHOT_DB_EXPORT_PATH" ]]; then
  echo "ERROR: Database export missing from snapshot: $SNAPSHOT_DB_EXPORT_PATH" >&2
  exit 1
fi
if [[ -d "$SOURCE_RUNTIME_DATA_DIR" && ! -d "$SNAPSHOT_RUNTIME_DATA_DIR" ]]; then
  echo "ERROR: Runtime data directory missing from snapshot: $SNAPSHOT_RUNTIME_DATA_DIR" >&2
  exit 1
fi
if [[ -d "$SOURCE_ROOT_DATA_DIR" && ! -d "$SNAPSHOT_ROOT_DATA_DIR" ]]; then
  echo "ERROR: Root data directory missing from snapshot: $SNAPSHOT_ROOT_DATA_DIR" >&2
  exit 1
fi
if [[ -d "$SOURCE_UPLOADS_DIR" && ! -d "$SNAPSHOT_RUNTIME_DATA_DIR/uploads" ]]; then
  echo "ERROR: Uploads directory missing from snapshot: $SNAPSHOT_RUNTIME_DATA_DIR/uploads" >&2
  exit 1
fi
if [[ -d "$SOURCE_CALENDAR_DATA_DIR" && ! -d "$SNAPSHOT_CALENDAR_DATA_DIR" ]]; then
  echo "ERROR: Calendar data directory missing from snapshot: $SNAPSHOT_CALENDAR_DATA_DIR" >&2
  exit 1
fi
if [[ ! -f "$STAGING_DIR/README.md" ]]; then
  echo "ERROR: Repo snapshot is incomplete; expected README.md at snapshot root." >&2
  exit 1
fi

mv "$STAGING_DIR" "$SNAPSHOT_DIR"
trap - INT TERM ERR EXIT
ln -sfn "$SNAPSHOT_DIR" "$LATEST_LINK"
rmdir "$LOCK_DIR" 2>/dev/null || true

SNAPSHOT_COUNT="$(find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*-*-*_*' | wc -l | tr -d ' ')"
if (( SNAPSHOT_COUNT > KEEP_COUNT )); then
  DELETE_COUNT=$((SNAPSHOT_COUNT - KEEP_COUNT))
  find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*-*-*_*' \
    | sort \
    | head -n "$DELETE_COUNT" \
    | while IFS= read -r OLD; do
        [[ -n "$OLD" ]] && rm -rf "$OLD"
      done
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] backup created at $SNAPSHOT_DIR"
