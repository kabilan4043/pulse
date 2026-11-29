#!/usr/bin/env node
// Sets the Pulse login password.
//
//   npm run set-password              type a password (hidden), stored only as an scrypt hash
//   npm run set-password -- --generate   create a strong random password and show it once
//
// Writes PULSE_PASSWORD_HASH and a fresh PULSE_SESSION_SECRET into .env.local (a new secret logs
// out every existing session) and prints both lines to paste into your hosting's environment
// variables (mark them as Secret/Sensitive). The password itself is never written anywhere.

import { randomBytes, scrypt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const N = 1 << 15; // 32768: ~100 ms per check, so guessing is slow
const R = 8;
const P = 1;
const MIN_LENGTH = 12;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env.local");

function ask(question, hidden) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Print the prompt, then echo nothing while typing.
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
  });
}

function hashPassword(password) {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 32, { N, r: R, p: P, maxmem: 256 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(`scrypt:${N}:${R}:${P}:${salt.toString("base64url")}:${key.toString("base64url")}`),
    ),
  );
}

function upsertEnv(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  if (re.test(text)) return text.replace(re, line);
  return `${text.replace(/\s*$/, "")}\n${line}\n`;
}

let password;
if (process.env.PULSE_NEW_PASSWORD) {
  // Non-interactive (e.g. automation): read from an environment variable, never a command-line
  // argument, so it doesn't show up in the process list or shell history.
  password = process.env.PULSE_NEW_PASSWORD;
  if (password.length < MIN_LENGTH) {
    console.error(`Too short: use at least ${MIN_LENGTH} characters.`);
    process.exit(1);
  }
} else if (process.argv.includes("--generate")) {
  // 24 random characters from a set without look-alikes (~140 bits).
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789-_";
  const bytes = randomBytes(24);
  password = Array.from(bytes, (b) => chars[b % chars.length]).join("");
  console.log("\nYour new Pulse password (shown once; save it in your password manager now):\n");
  console.log(`    ${password}\n`);
} else {
  if (!process.stdin.isTTY) {
    console.error("Run this in a terminal so the password can be typed hidden, or use --generate.");
    process.exit(1);
  }
  password = await ask(`New Pulse password (at least ${MIN_LENGTH} characters, typing is hidden): `, true);
  if (password.length < MIN_LENGTH) {
    console.error(`Too short: use at least ${MIN_LENGTH} characters. A few random words works well, e.g. "mango river lamp 47 cloud".`);
    process.exit(1);
  }
  const again = await ask("Type it again: ", true);
  if (again !== password) {
    console.error("The two passwords don't match. Nothing was changed.");
    process.exit(1);
  }
}

const hash = await hashPassword(password);
const secret = randomBytes(32).toString("base64url");

let env = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
if (!/^# ---------- Pulse login/m.test(env)) env = `${env.replace(/\s*$/, "")}\n\n# ---------- Pulse login (created by npm run set-password) ----------\n`;
env = upsertEnv(env, "PULSE_PASSWORD_HASH", hash);
env = upsertEnv(env, "PULSE_SESSION_SECRET", secret);
writeFileSync(envPath, env);

console.log("Saved to .env.local. Restart `npm run dev` to use it locally.\n");
console.log("For Vercel/Hostinger, add these two as Secret environment variables, then redeploy:\n");
console.log(`PULSE_PASSWORD_HASH=${hash}`);
console.log(`PULSE_SESSION_SECRET=${secret}\n`);
console.log("Changing the password later logs out every open session.");
