#!/usr/bin/env node
/**
 * Lists every git repo under a folder that has uncommitted changes or unpushed commits.
 *
 *   node scripts/check-local.js ~/projects
 *   node scripts/check-local.js ~/projects --all     # also list clean repos
 *   node scripts/check-local.js ~/projects --depth 6 # search deeper (default 4)
 *
 * Uses local refs only (no network). Run `git fetch` in a repo first if you want
 * ahead/behind counts against the latest remote state.
 */
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SKIP = new Set(["node_modules", ".next", "dist", "build", "out", ".venv", "venv", "vendor", "target", ".cache"]);
const CONCURRENCY = 8;

function parseArgs(argv) {
  const args = { root: null, all: false, depth: 4 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") args.all = true;
    else if (a === "--depth") args.depth = Number(argv[++i]) || args.depth;
    else if (a === "-h" || a === "--help") args.help = true;
    else if (!args.root) args.root = a;
  }
  return args;
}

function expandHome(p) {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(os.homedir(), p.slice(2));
  return p;
}

function git(cwd, args) {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: stdout.toString().trimEnd(), err: stderr.toString().trim() });
    });
  });
}

/** Finds directories containing a .git entry (dir or file, so worktrees/submodules count). */
function findRepos(root, maxDepth) {
  const repos = [];
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((e) => e.name === ".git")) {
      repos.push(dir);
      return; // don't descend into a repo (nested repos are usually submodules)
    }
    if (depth >= maxDepth) return;
    for (const e of entries) {
      if (e.isDirectory() && !e.isSymbolicLink() && !SKIP.has(e.name) && !e.name.startsWith(".")) {
        walk(path.join(dir, e.name), depth + 1);
      }
    }
  };
  walk(root, 0);
  return repos;
}

async function inspect(repo) {
  const [status, refs, stash] = await Promise.all([
    git(repo, ["status", "--porcelain=v1", "--branch"]),
    git(repo, ["for-each-ref", "--format=%(refname:short)\t%(upstream:short)\t%(upstream:track)", "refs/heads"]),
    git(repo, ["stash", "list"]),
  ]);
  if (!status.ok) return { repo, error: status.err || "git status failed" };

  const lines = status.out.split("\n").filter(Boolean);
  const head = lines[0]?.startsWith("## ") ? lines.shift().slice(3) : "";
  const current = head.split("...")[0].replace(/^No commits yet on /, "");
  const changes = { staged: 0, modified: 0, untracked: 0, conflicted: 0 };
  for (const l of lines) {
    const x = l[0], y = l[1];
    if (x === "?" && y === "?") changes.untracked++;
    else if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) changes.conflicted++;
    else {
      if (x !== " ") changes.staged++;
      if (y !== " ") changes.modified++;
    }
  }

  const branches = [];
  for (const line of refs.out.split("\n").filter(Boolean)) {
    const [name, upstream, track] = line.split("\t");
    if (upstream) {
      const ahead = Number(/ahead (\d+)/.exec(track)?.[1] ?? 0);
      const behind = Number(/behind (\d+)/.exec(track)?.[1] ?? 0);
      if (track === "[gone]") branches.push({ name, upstream, gone: true });
      else if (ahead > 0) branches.push({ name, upstream, ahead, behind });
    } else {
      // No upstream: count commits that aren't on any remote branch.
      const r = await git(repo, ["rev-list", "--count", name, "--not", "--remotes"]);
      const n = Number(r.out) || 0;
      if (n > 0) branches.push({ name, noUpstream: true, ahead: n });
    }
  }

  const stashCount = stash.ok ? stash.out.split("\n").filter(Boolean).length : 0;
  const dirty = lines.length > 0;
  return { repo, current, changes, dirty, branches, stashCount, needsAttention: dirty || branches.length > 0 };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = c(1), dim = c(2), red = c(31), green = c(32), yellow = c(33), cyan = c(36);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.root) {
    console.log("Usage: node scripts/check-local.js <folder> [--all] [--depth N]");
    process.exit(args.help ? 0 : 1);
  }
  const root = path.resolve(expandHome(args.root));
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    console.error(red(`Not a directory: ${root}`));
    process.exit(1);
  }

  const gitCheck = await git(root, ["--version"]);
  if (!gitCheck.ok) {
    console.error(red("git was not found on PATH."));
    process.exit(1);
  }

  const t0 = Date.now();
  const repos = findRepos(root, args.depth);
  const results = await mapLimit(repos, CONCURRENCY, inspect);
  const flagged = results.filter((r) => r.error || r.needsAttention);
  const shown = args.all ? results : flagged;

  console.log(dim(`Scanned ${repos.length} repo(s) under ${root} in ${Date.now() - t0} ms\n`));

  for (const r of shown) {
    const rel = path.relative(root, r.repo) || ".";
    if (r.error) {
      console.log(`${red("✖")} ${bold(rel)}  ${red(r.error)}`);
      continue;
    }
    console.log(`${r.needsAttention ? yellow("●") : green("✔")} ${bold(rel)} ${dim(`(${r.current})`)}`);
    if (r.dirty) {
      const parts = [];
      if (r.changes.staged) parts.push(`${r.changes.staged} staged`);
      if (r.changes.modified) parts.push(`${r.changes.modified} modified`);
      if (r.changes.untracked) parts.push(`${r.changes.untracked} untracked`);
      if (r.changes.conflicted) parts.push(red(`${r.changes.conflicted} conflicted`));
      console.log(`    uncommitted: ${parts.join(", ")}`);
    }
    for (const b of r.branches) {
      if (b.gone) console.log(`    ${cyan(b.name)}: upstream ${b.upstream} is gone`);
      else if (b.noUpstream) console.log(`    ${cyan(b.name)}: ${b.ahead} commit(s) not on any remote (no upstream)`);
      else console.log(`    ${cyan(b.name)}: ${b.ahead} unpushed → ${b.upstream}${b.behind ? dim(` (behind ${b.behind})`) : ""}`);
    }
    if (r.stashCount && r.needsAttention) console.log(dim(`    ${r.stashCount} stash entr${r.stashCount === 1 ? "y" : "ies"}`));
  }

  if (flagged.length === 0) console.log(green("All repos are clean and pushed."));
  else console.log(`\n${yellow(String(flagged.length))} of ${repos.length} repo(s) need attention.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
