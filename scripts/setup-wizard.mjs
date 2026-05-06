#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const serverDir = path.join(root, "server");
const profilePath = path.join(serverDir, "profiles", "local.json");
const envPath = path.join(serverDir, ".env");

const rl = readline.createInterface({ input, output });
const ask = async (question, fallback = "") => {
  const suffix = fallback ? ` [${fallback}]` : "";
  const answer = (await rl.question(`${question}${suffix}: `)).trim();
  return answer || fallback;
};

const mode = await ask("Setup mode (single-user/lab)", "single-user");
const organizationName = await ask("Organization or workspace name", mode === "lab" ? "Example Lab" : "BenchOS");
const adminName = await ask("Initial admin display name", "BenchOS Admin");
const adminEmail = await ask("Initial admin email");
const adminPassword = await ask("Initial admin password");
const appBaseUrl = await ask("App base URL", "http://localhost:5173");
const dataDir = await ask("Runtime data directory", "./data");
const enableEmail = (await ask("Configure SMTP email now? (yes/no)", "no")).toLowerCase().startsWith("y");

let smtp = {};
if (enableEmail) {
  smtp = {
    SMTP_HOST: await ask("SMTP host"),
    SMTP_PORT: await ask("SMTP port", "587"),
    SMTP_SECURE: await ask("SMTP secure true/false", "false"),
    SMTP_USER: await ask("SMTP user"),
    SMTP_PASS: await ask("SMTP password or app password"),
    PASSWORD_RESET_FROM: await ask("Sender email", adminEmail),
    SIGNUP_REQUEST_NOTIFICATION_EMAILS: await ask("Signup notification recipients", adminEmail)
  };
}

fs.mkdirSync(path.dirname(profilePath), { recursive: true });
fs.writeFileSync(profilePath, JSON.stringify({
  meta: { id: "local", version: "1" },
  branding: { organizationName },
  notebook: {
    rootFolderName: organizationName,
    templatesFolderName: "Templates",
    sharedTemplatesFolderName: "Shared",
    legacyTemplateRootAliases: [`${organizationName} Templates`],
    defaultUnfiledRoot: organizationName
  },
  auth: {
    seedAdmin: {
      enabled: true,
      name: "BenchOS Admin",
      email: "admin@benchos.local",
      nameEnvVar: "ADMIN_NAME",
      emailEnvVar: "ADMIN_EMAIL",
      passwordEnvVar: "ADMIN_PASSWORD",
      defaultPassword: null
    },
    signupRequestNotificationEmails: [],
    passwordResetFromEmail: null,
    passwordResetSubject: "BenchOS temporary password",
    signupApprovalSubject: "Your BenchOS account is ready",
    signupDenialSubject: "BenchOS access request update"
  },
  registry: {
    kinds: [
      { key: "primers", label: "Primers", enabled: true },
      { key: "plasmid", label: "Plasmid", enabled: true },
      { key: "expression", label: "Expression", enabled: true },
      { key: "protein_preparation", label: "Protein preparation", enabled: true },
      { key: "cryo_em_grid", label: "Cryo-EM Grid", enabled: true },
      { key: "papers", label: "Papers", enabled: true },
      { key: "cell_line", label: "Cell line", enabled: true },
      { key: "instrument", label: "Instrument", enabled: true }
    ],
    naming: {}
  },
  agent: {
    builtInSharedSkills: [
      {
        name: "benchos-standard",
        description: "Standard BenchOS workflow.",
        relativePath: "benchos-standard",
        source: "builtin:server/agent_runtime/skills/benchos-standard",
        version: "1",
        required: true
      },
      {
        name: "benchos-cli",
        description: "BenchOS CLI command reference.",
        relativePath: "benchos-cli",
        source: "builtin:server/agent_runtime/skills/benchos-cli",
        version: "1",
        required: true
      }
    ],
    defaultCapabilityPacks: ["bash-basic", "node-basic", "python-basic"]
  }
}, null, 2) + "\n");

const env = {
  JWT_SECRET: crypto.randomBytes(48).toString("base64url"),
  HOST: "127.0.0.1",
  PORT: "4000",
  LABBOOK_PROFILE_FILE: "./profiles/local.json",
  LABBOOK_DATA_DIR: dataDir,
  LABBOOK_DB_PATH: `${dataDir}/labbook.db`,
  LABBOOK_UPLOADS_DIR: `${dataDir}/uploads`,
  ADMIN_NAME: adminName,
  ADMIN_EMAIL: adminEmail,
  ADMIN_PASSWORD: adminPassword,
  APP_BASE_URL: appBaseUrl,
  LABBOOK_CHAT_BACKEND: "pi-agent",
  OPENAI_API_KEY: "",
  ...smtp
};

fs.writeFileSync(envPath, Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n") + "\n");
fs.mkdirSync(path.resolve(serverDir, dataDir, "uploads"), { recursive: true });
rl.close();

console.log("\nCreated:");
console.log(`- ${path.relative(root, envPath)}`);
console.log(`- ${path.relative(root, profilePath)}`);
console.log("\nNext:");
console.log("1. cd server && npm install && npm run dev");
console.log("2. cd client && npm install && npm run dev");
  