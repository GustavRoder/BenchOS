# Email Setup

BenchOS uses email for forgot-password delivery, request-access notifications, signup approvals, signup denials, feedback notifications, and admin delivery tests.

## Required Production Settings

```sh
APP_BASE_URL=https://benchos.example.org
PASSWORD_RESET_FROM=<sender-address>
SIGNUP_REQUEST_NOTIFICATION_EMAILS=<admin-address-list>
SMTP_HOST=<smtp-host>
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<smtp-user>
SMTP_PASS=<smtp-password-or-app-password>
```

Equivalent password-reset-specific names are also supported:

- `PASSWORD_RESET_SMTP_HOST`
- `PASSWORD_RESET_SMTP_PORT`
- `PASSWORD_RESET_SMTP_SECURE`
- `PASSWORD_RESET_SMTP_USER`
- `PASSWORD_RESET_SMTP_PASS`

## Request Access Flow

1. A visitor submits the request-access form.
2. BenchOS stores a signup request.
3. BenchOS emails configured admins.
4. An admin approves or denies the request from Settings.
5. Approval creates an account and sends account-ready instructions.

## Email Command Mode

Set `PASSWORD_RESET_EMAIL_COMMAND` if you use a local mailer script. BenchOS passes message fields as environment variables and pipes the text body to stdin.

## Validation

Use Settings as an admin to send a password reset test email. Then submit a request-access test and verify the notification and approval messages.
  