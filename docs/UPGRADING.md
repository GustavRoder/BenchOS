# Upgrading

1. Stop the server.
2. Run `./scripts/daily_backup.sh`.
3. Update the app code.
4. Run `cd server && npm install && npm run build`.
5. Run `cd client && npm install && npm run build`.
6. Start the server and verify login, uploads, registry, and request-access email.

Keep runtime data and profiles outside Git so upgrades can replace app code without replacing user data.
  