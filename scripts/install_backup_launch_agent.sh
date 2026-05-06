#!/bin/bash

set -euo pipefail

LABEL="com.benchos.labbook.backup"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
PLIST_PATH="${LAUNCH_AGENTS_DIR}/${LABEL}.plist"
RUN_SCRIPT="${PROJECT_DIR}/scripts/run_backup_job.sh"
USER_ID="$(id -u)"
DOMAIN_TARGET="gui/${USER_ID}"
SERVICE_TARGET="${DOMAIN_TARGET}/${LABEL}"

if [ ! -x "${RUN_SCRIPT}" ]; then
  echo "Backup run script is missing or not executable: ${RUN_SCRIPT}" >&2
  exit 1
fi

mkdir -p "${LAUNCH_AGENTS_DIR}" "${PROJECT_DIR}/.daily-backups"

cat > "${PLIST_PATH}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${RUN_SCRIPT}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${PROJECT_DIR}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${PATH}</string>
  </dict>
  <key>RunAtLoad</key>
  <false/>
  <key>StartCalendarInterval</key>
  <array>
    <dict>
      <key>Hour</key>
      <integer>0</integer>
      <key>Minute</key>
      <integer>0</integer>
    </dict>
    <dict>
      <key>Hour</key>
      <integer>12</integer>
      <key>Minute</key>
      <integer>0</integer>
    </dict>
  </array>
  <key>StandardOutPath</key>
  <string>${PROJECT_DIR}/.daily-backups/backup.launchd.stdout.log</string>
  <key>StandardErrorPath</key>
  <string>${PROJECT_DIR}/.daily-backups/backup.launchd.stderr.log</string>
</dict>
</plist>
EOF

chmod 644 "${PLIST_PATH}"

CURRENT_CRON="$(crontab -l 2>/dev/null || true)"
if [[ -n "${CURRENT_CRON}" ]]; then
  FILTERED_CRON="$(printf '%s\n' "${CURRENT_CRON}" | grep -v '/Users/benchos/labbook/scripts/daily_backup.sh' || true)"
  if [[ -n "${FILTERED_CRON}" ]]; then
    printf '%s\n' "${FILTERED_CRON}" | crontab -
  else
    crontab -r || true
  fi
fi

launchctl bootout "${DOMAIN_TARGET}" "${PLIST_PATH}" >/dev/null 2>&1 || true
launchctl bootstrap "${DOMAIN_TARGET}" "${PLIST_PATH}"
launchctl enable "${SERVICE_TARGET}" >/dev/null 2>&1 || true

echo "Installed ${LABEL}"
echo "Plist: ${PLIST_PATH}"
echo "Schedule: daily at 00:00 and 12:00"
echo "Cron backup entry removed if present."
