# Configuration Reference

## Core

- `HOST`: server bind address.
- `PORT`: server port.
- `JWT_SECRET`: required long random signing secret.
- `APP_BASE_URL`: public client URL used in emails.
- `CORS_ORIGINS`: comma-separated browser origins allowed to call the API. Defaults to `APP_BASE_URL`.

## Profile

- `LABBOOK_PROFILE`: built-in or profile-directory profile id.
- `LABBOOK_PROFILE_FILE`: explicit JSON profile path.
- `LABBOOK_PROFILES_DIR`: directory for profile lookup.

## Runtime Data

- `LABBOOK_DATA_DIR`: runtime state directory.
- `LABBOOK_DB_PATH`: SQLite database path.
- `LABBOOK_UPLOADS_DIR`: uploaded files.
- `LABBOOK_MAX_UPLOAD_FILE_SIZE_BYTES`: upload limit.

## Seed Admin

- `ADMIN_NAME`
- `ADMIN_EMAIL`
- `ADMIN_PASSWORD`

## Email

- `PASSWORD_RESET_FROM`
- `SIGNUP_REQUEST_NOTIFICATION_EMAILS`
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_SECURE`
- `SMTP_USER`
- `SMTP_PASS`

## AI And Agent

- `OPENAI_API_KEY`
- `OPENAI_MODEL`
- `LABBOOK_CHAT_BACKEND`
- `BENCHOS_AGENT_IMAGE`
- `BENCHOS_AGENT_DATA_DIR`
- `BENCHOS_AGENT_LABBOOK_API_BASE_URL`
- `BENCHOS_AGENT_WEB_ALLOWLIST`

## Optional Integrations

Slack, display publishing, printer integrations, and vendor integrations are disabled unless their corresponding environment variables are set.
  
