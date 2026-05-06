# Troubleshooting

## Server install fails on sqlite3

Install native build tools for your OS and rerun `npm install`.

## Client cannot reach API

Check that the server is running on `PORT`, that Vite proxy settings point to the server, and that any reverse proxy forwards `/api` and `/uploads`.

## Seed admin does not appear

Ensure `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `JWT_SECRET` are set before first startup.

## Request-access emails do not send

Verify SMTP settings, `APP_BASE_URL`, and `SIGNUP_REQUEST_NOTIFICATION_EMAILS`. Send the admin test email from Settings.

## Agent containers cannot reach BenchOS

Set `BENCHOS_AGENT_LABBOOK_API_BASE_URL` to an address reachable from Docker. On Docker Desktop, `http://host.docker.internal:4000` is usually correct.
  