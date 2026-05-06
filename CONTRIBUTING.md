# Contributing To BenchOS

Thank you for helping improve BenchOS. This repository is intended to stay usable as a clean public starting point for labs and individuals, so contributions should be focused, reproducible, and free of private data.

## Development Setup

Install and build both packages before submitting changes:

```sh
cd server
npm install
npm run build
npm audit --package-lock-only

cd ../client
npm install
npm run build
npm audit --package-lock-only
```

Run the release hygiene audit from the repository root:

```sh
node scripts/audit-public-release.mjs
```

## Pull Request Guidelines

- Keep changes scoped to one bug fix, feature, or documentation improvement.
- Follow existing code style and local patterns.
- Add or update tests when changing behavior.
- Update documentation when changing setup, configuration, deployment, or user-facing workflows.
- Avoid unrelated formatting churn.
- Do not commit generated build output, `node_modules`, runtime databases, uploads, logs, backups, `.env` files, or private profiles.

## Security And Privacy

Never include:

- API keys, access tokens, private keys, JWT secrets, SMTP credentials, or passwords.
- Real lab member names, email addresses, private hostnames, or institutional internal URLs.
- Runtime SQLite databases.
- Uploaded experiment files, notebooks, logs, or backups.
- Private profile overlays.

Use placeholders such as:

- `admin@example.invalid`
- `benchos.example.org`
- `<openai-api-key>`
- `<generate-a-long-random-secret>`

## Reporting Issues

For bugs, include:

- What you expected to happen.
- What actually happened.
- Steps to reproduce.
- Operating system and Node.js version.
- Whether this is single-user, lab deployment, or Docker agent runtime.
- Relevant sanitized logs or screenshots.

For security issues, avoid posting secrets or exploit details publicly. Contact the repository maintainers through their preferred private security channel once one is published.

## Dependency Updates

When updating dependencies:

- Keep `package.json` and `package-lock.json` in sync.
- Run `npm audit --package-lock-only` in both `server` and `client`.
- Run both production builds.
- Note any major-version compatibility risks in the pull request.

## Release Checklist

Before preparing a public release:

```sh
node scripts/audit-public-release.mjs
cd server && npm install && npm audit --package-lock-only && npm run build
cd ../client && npm install && npm audit --package-lock-only && npm run build
```

Confirm the repository does not contain `.git` history from a private installation, `.env`, `.DS_Store`, runtime data, uploads, logs, backups, databases, or private profile files.
