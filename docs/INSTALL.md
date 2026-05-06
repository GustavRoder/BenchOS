# Install BenchOS

## Prerequisites

- Git.
- Node.js 22 LTS or newer with npm.
- A terminal shell.
- Native build tools if `sqlite3` cannot use a prebuilt package.
- Docker Engine or Docker Desktop only if you want the optional agent sandbox.

macOS native build tools:

```sh
xcode-select --install
```

Debian or Ubuntu native build tools:

```sh
sudo apt update
sudo apt install -y build-essential python3 make g++
```

## First Run

1. Install the server:
   ```sh
   cd server
   npm install
   cp .env.example .env
   ```
2. Edit `server/.env`. At minimum set:
   ```sh
   JWT_SECRET=<generate-a-long-random-secret>
   ADMIN_NAME=<initial-admin-name>
   ADMIN_EMAIL=<initial-admin-email>
   ADMIN_PASSWORD=<strong-initial-password>
   ```
3. Start the server:
   ```sh
   npm run dev
   ```
4. Install and start the client in another terminal:
   ```sh
   cd client
   npm install
   npm run dev
   ```
5. Open `http://localhost:5173` and sign in with the seed admin account.

## Build Check

```sh
cd server && npm run build
cd ../client && npm run build
```
  