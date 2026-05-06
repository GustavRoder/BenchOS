# Security Notes

- Never commit `.env`, runtime data, SQLite databases, uploads, logs, backups, or private profiles.
- Use a fresh `JWT_SECRET` for every deployment.
- Use strong seed admin passwords and rotate the initial password after first login.
- Keep `LABBOOK_PROFILE_FILE` outside Git for real deployments.
- Treat Docker agent containers as privileged infrastructure. Only enable the agent runtime on hosts where Docker access is acceptable.
- Run `node scripts/audit-public-release.mjs` before publishing.
- Consider running external scanners such as Gitleaks, TruffleHog, and GitHub secret scanning against the generated public repository before making it public.

## Backup Policy

Backups are written under `.daily-backups/`, which is ignored by Git. Backups may contain all user data and must be stored and shared accordingly.
  