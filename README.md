# BenchOS

Forked by Gustav Roder on 2026-Dec-03

BenchOS is a local-first workspace for research labs and individual scientists. It combines a lab notebook, registry, storage tracking, equipment scheduling, sequence tools, scientific utilities, and an optional assistant runtime in one self-hosted application.

This repository is the public V1 source release. It is intentionally blank: it contains no runtime database, uploads, logs, backups, private profile, API keys, personal accounts, or lab-specific data. Start from this repository to create your own BenchOS installation.

BenchOS is a Farnung Lab software project from the [Farnung Lab](https://www.farnunglab.com). It was made by Quentin Smith, a postdoctoral research fellow in Lucas Farnung's lab, and Lucas Farnung with assistance from ChatGPT and Claude. Learn more at [BenchOS.ai](http://benchos.ai).

## What BenchOS Includes

- Electronic lab notebook with entries, templates, attachments, widgets, sharing, and version-aware workflows.
- Registry for primers, plasmids, expression records, protein preparations, cryo-EM grids, papers, cell lines, and instruments.
- Sequence workspace with construct viewing, primer design, digest utilities, ORF tools, mutagenesis helpers, and import/export support.
- Storage and cryo tracking views for freezers, racks, drawers, grids, containers, microscope staging, and ownership.
- Calendar and equipment booking interfaces.
- Scientific tools for PCR setup, buffer calculations, A280, protein parameters, plasmid creation, gel annotation, BigBac assembly, and label printing workflows.
- Optional AI/agent runtime with Docker isolation and built-in BenchOS skills.
- Lab deployment support for reverse proxies, SMTP email, backups, profiles, and runtime data stored outside Git.

## Repository Layout

```text
client/                    React + Vite frontend
server/                    Node.js/Express API, SQLite data layer, agent bridge
server/agent_runtime/       Optional Docker agent runtime and built-in skills
server/registry_import_templates/
docs/                      Installation, deployment, security, email, Docker, upgrade docs
ops/nginx/                 Example nginx reverse-proxy config
scripts/                   Setup, backup, release-audit utilities
```

## Quick Start

Prerequisites:

- Node.js 22 LTS or newer.
- npm.
- Git.
- A terminal shell.
- Native build tools if `sqlite3` cannot use a prebuilt package.
- Docker Desktop or Docker Engine only if you want the optional agent sandbox.

Clone the repository:

```sh
git clone https://github.com/your-org/BenchOS.git
cd BenchOS
```

Install and configure the server:

```sh
cd server
npm install
cp .env.example .env
```

Edit `server/.env` and set at minimum:

```sh
JWT_SECRET=<generate-a-long-random-secret>
ADMIN_NAME=<initial-admin-name>
ADMIN_EMAIL=<initial-admin-email>
ADMIN_PASSWORD=<strong-initial-password>
```

Start the server:

```sh
npm run dev
```

In another terminal, start the client:

```sh
cd client
npm install
npm run dev
```

Open:

```text
http://localhost:5173
```

Sign in with the seed admin account from `server/.env`.

## Guided Setup

For a first-run wizard that writes a local profile and `.env` file:

```sh
node scripts/setup-wizard.mjs
```

The wizard creates:

- `server/.env`
- `server/profiles/local.json`
- local runtime data directories

Never commit generated `.env`, runtime data, uploads, logs, backups, or private profiles.

## Configuration

BenchOS reads server configuration from environment variables. The most important values are:

- `JWT_SECRET`: required signing secret.
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`: initial seed admin.
- `APP_BASE_URL`: public client URL used in emails.
- `CORS_ORIGINS`: comma-separated browser origins allowed to call the API. Defaults to `APP_BASE_URL`.
- `LABBOOK_DATA_DIR`, `LABBOOK_DB_PATH`, `LABBOOK_UPLOADS_DIR`: runtime data locations.
- `LABBOOK_PROFILE`, `LABBOOK_PROFILE_FILE`, `LABBOOK_PROFILES_DIR`: profile selection.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`: email delivery.
- `OPENAI_API_KEY`, `LABBOOK_CHAT_BACKEND`, `BENCHOS_AGENT_*`: optional assistant and agent runtime.
- `SLACK_*`, `BLOB_READ_WRITE_TOKEN`, printer and vendor integration variables: optional integrations.

See [docs/CONFIGURATION.md](docs/CONFIGURATION.md) for the full reference.

## Dependencies

Runtime:

- Node.js 22 LTS or newer.
- SQLite via the `sqlite` and `sqlite3` packages.
- npm for package installation.

Server dependencies include:

- Express for the API.
- SQLite for local-first persistence.
- Zod for validation.
- JSON Web Tokens and bcryptjs for authentication.
- Multer for upload handling.
- Nodemailer for optional SMTP email.
- Slack and Vercel Blob SDKs for optional integrations.

Client dependencies include:

- React 18.
- Vite 8.
- TipTap editor packages.
- Mol* / Molstar and sequence-related packages.
- Tailwind/PostCSS styling.
- Vitest and Playwright tooling.

Optional:

- Docker for the isolated agent runtime.
- Native build tools if your platform needs to compile SQLite bindings.
- SMTP service for password reset, request-access, signup approval, and feedback emails.

## Development Commands

Server:

```sh
cd server
npm install
npm run dev
npm run build
npm audit --package-lock-only
```

Client:

```sh
cd client
npm install
npm run dev
npm run build
npm audit --package-lock-only
```

Public release audit:

```sh
node scripts/audit-public-release.mjs
```

## Production And Lab Deployment

For a shared lab deployment, keep app code, runtime data, profiles, and secrets separate:

```text
/opt/benchos/app
/opt/benchos/runtime/data
/opt/benchos/runtime/data/uploads
/opt/benchos/config/server.env
/opt/benchos/profiles/lab.json
```

Use HTTPS for network-facing deployments. Configure a reverse proxy for:

- `/` to the client.
- `/api` to the server.
- `/uploads` to the server.

See:

- [docs/LAB_DEPLOYMENT.md](docs/LAB_DEPLOYMENT.md)
- [ops/nginx/benchos.example.conf](ops/nginx/benchos.example.conf)
- [docs/EMAIL.md](docs/EMAIL.md)
- [docs/DOCKER.md](docs/DOCKER.md)

## Backups

BenchOS includes:

```sh
./scripts/daily_backup.sh
```

Backups are written under `.daily-backups/`, which is ignored by Git. Backups can contain all user data and should be stored, transferred, and retained accordingly.

See [docs/SECURITY.md](docs/SECURITY.md) and [docs/UPGRADING.md](docs/UPGRADING.md).

## Security And Release Hygiene

Before publishing or tagging a release:

```sh
node scripts/audit-public-release.mjs
cd server && npm install && npm audit --package-lock-only && npm run build
cd ../client && npm install && npm audit --package-lock-only && npm run build
```

Also consider running GitHub secret scanning, Gitleaks, or TruffleHog on the final repository.

This public V1 release was prepared to exclude:

- Git history from private installations.
- `.env` files.
- Runtime databases.
- Uploads and generated data.
- Logs and process files.
- Backups.
- Private lab profiles.
- API keys and tokens.
- Finder metadata such as `.DS_Store`.

## Documentation

- [docs/INSTALL.md](docs/INSTALL.md): complete first-run installation steps.
- [docs/SINGLE_USER.md](docs/SINGLE_USER.md): local single-user setup.
- [docs/LAB_DEPLOYMENT.md](docs/LAB_DEPLOYMENT.md): multi-user lab deployment.
- [docs/EMAIL.md](docs/EMAIL.md): password reset and request-access email setup.
- [docs/DOCKER.md](docs/DOCKER.md): optional Docker agent runtime.
- [docs/CONFIGURATION.md](docs/CONFIGURATION.md): environment variable reference.
- [docs/SECURITY.md](docs/SECURITY.md): secrets, backups, and release hygiene.
- [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md): common setup problems.
- [docs/UPGRADING.md](docs/UPGRADING.md): upgrade workflow.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

Good first contributions include:

- Installation and deployment documentation improvements.
- Bug fixes with focused tests.
- Small UI polish that follows the existing design language.
- New import templates or self-contained scientific utility improvements.
- Reproducible issue reports with logs, environment details, and steps.

Do not include private lab data, credentials, runtime databases, uploaded files, logs, or backups in issues or pull requests.

## License

BenchOS V1 is licensed under the GNU Affero General Public License v3.0 or later.

See [LICENSE](LICENSE) for the full license text.
