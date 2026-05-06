# Single-User Setup

Use this mode when one person runs BenchOS on one computer.

Recommended settings:

```sh
HOST=127.0.0.1
PORT=4000
APP_BASE_URL=http://localhost:5173
LABBOOK_PROFILE=default
LABBOOK_DATA_DIR=./data
LABBOOK_DB_PATH=./data/labbook.db
LABBOOK_UPLOADS_DIR=./data/uploads
```

Email delivery can be left unconfigured for local development. Production-style password reset and request-access workflows require SMTP; see `docs/EMAIL.md`.

Run backups manually with:

```sh
./scripts/daily_backup.sh
```
  