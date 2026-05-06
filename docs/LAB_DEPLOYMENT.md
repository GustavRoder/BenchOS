# Lab Deployment

Use this mode when BenchOS is shared by multiple users.

## Recommended Layout

Keep runtime state outside Git:

```text
/opt/benchos/app
/opt/benchos/runtime/data
/opt/benchos/runtime/data/uploads
/opt/benchos/config/server.env
/opt/benchos/profiles/lab.json
```

Set:

```sh
LABBOOK_ENV_FILE=/opt/benchos/config/server.env
LABBOOK_PROFILE_FILE=/opt/benchos/profiles/lab.json
LABBOOK_DATA_DIR=/opt/benchos/runtime/data
LABBOOK_DB_PATH=/opt/benchos/runtime/data/labbook.db
LABBOOK_UPLOADS_DIR=/opt/benchos/runtime/data/uploads
APP_BASE_URL=https://benchos.example.org
```

## Reverse Proxy

Proxy:

- `/` to the client.
- `/api` to the server.
- `/uploads` to the server.

Use HTTPS for any network-facing deployment. See `ops/nginx/benchos.example.conf` for a template.

## Access Requests

BenchOS supports request-access from the sign-in page. Configure SMTP and `SIGNUP_REQUEST_NOTIFICATION_EMAILS`, then admins can approve or deny requests in Settings.
  