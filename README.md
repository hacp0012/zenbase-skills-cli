# `@hacp0012/zenbase-skills`

Official zero-dependency Node.js CLI to install, update, inspect, and uninstall **Zenbase AI Agent Skills** in your client projects or globally.

Compatible with **Antigravity** (`.agents/skills`), **Claude Code** (`.claude/skills`), **Cursor** (`.cursor/skills`), **OpenAI Codex** (`.codex/skills`), **Windsurf** (`.windsurf/skills`), **GitHub Copilot** (`.github/skills`), as well as any custom directory.

---

## Zero-Residue Usage (Recommended)

**Do not run `npm install`** in your projects (especially **Flutter / Dart**, **PHP**, **Python**, **Go**, etc.): run directly with **`npx`** so no `node_modules/`, `package.json`, or `package-lock.json` is left behind:

```bash
# Interactive wizard (recommended) — zero npm files created in your project
npx -y @hacp0012/zenbase-skills
```

> **Tip for Flutter / non-Node.js projects:** `npx -y @hacp0012/zenbase-skills` downloads and runs the binary from npm's temporary global cache (`~/.npm/_npx`), writing **only** the `SKILL.md` files into `.agents/skills/` (or `.claude/skills/`, `.cursor/skills/`, etc.).

### Cleaning Up npm Residues (`--clean` / `clean`)

If `@hacp0012/zenbase-skills` was accidentally installed locally (`npm i @hacp0012/zenbase-skills`) inside a Flutter or non-Node.js project:

```bash
# Install skills then automatically remove node_modules, package.json, and package-lock.json
npx -y @hacp0012/zenbase-skills --all --agents antigravity --clean --yes

# Or clean up local npm residues anytime
npx -y @hacp0012/zenbase-skills clean --yes
```

- In a **non-Node.js project** (where `package.json` only contains `@hacp0012/zenbase-skills`), `clean` / `--clean` cleanly removes `node_modules/`, `package.json`, and `package-lock.json`.
- In a **real Node.js project** (with other dependencies or scripts), `package.json`, `package-lock.json`, and all other packages are **preserved**: only `@hacp0012/zenbase-skills` is stripped.
- In interactive mode, if local npm residues are detected after installation, the CLI automatically offers to clean them up.

---

## Quick Usage

### 1. Interactive Mode (Recommended)

```bash
npx -y @hacp0012/zenbase-skills
```

The interactive wizard guides you step by step (`↑`/`↓` to navigate, `Space` to toggle, `a` to toggle all, `Enter` to confirm):

1. **Auto-detection** of AI assistants already configured in your project.
2. **Install scope**: current project (`./`, shareable via Git) or user global (`~/`).
3. **Target AI assistants** (and/or custom directory path).
4. **Zenbase Skills selection**, with live status badges (`[up to date]`, `[update available]`).
5. **Conflict handling** if a skill already exists with local edits.
6. **Summary & confirmation** before writing to disk.

### 2. Automated / Direct Mode (CI, Scripts, Fast Onboarding)

```bash
# Install all skills for Antigravity and Claude Code without prompts
npx -y @hacp0012/zenbase-skills --all --agents antigravity,claude --yes

# Install specific skills into a custom directory
npx -y @hacp0012/zenbase-skills --skills zenbase-sdk-integration,zenbase-realtime-push --dir .agents/skills --yes

# Dry-run without writing files
npx -y @hacp0012/zenbase-skills --all --agents cursor --dry-run --yes

# List the available catalog (text or JSON)
npx -y @hacp0012/zenbase-skills list
npx -y @hacp0012/zenbase-skills list --json

# Check installed / outdated skills in the project
npx -y @hacp0012/zenbase-skills status

# Cleanly uninstall Zenbase skills (without touching custom user skills)
npx -y @hacp0012/zenbase-skills uninstall --skills zenbase-mcp-workflow --agents antigravity --yes
```

---

## Bundled Skills

| Slug | Purpose |
| :--- | :--- |
| `zenbase-sdk-integration` | `@hacp0012/zenbase-sdk` integration (JS/TS/Node/Web, `zb_pub_`/`zb_sec_` separation, JSON1 CRUD, Auth, Storage, `ZenbaseBlob`) |
| `zenbase-web-functions` | Serverless Web Functions in JS (`worker_threads`) & PHP 8.5 (`event`, `context`, 5s sandbox, MCP deployment) |
| `zenbase-mcp-workflow` | Operational workflow for the `zenbase-app` MCP server (`zenbase://` discovery, granular permissions, security safeguards) |
| `zenbase-realtime-push` | Zenbase Realtime (WS/SSE, DB Events, Presence, Broadcast) and sovereign Zenbase Push (VAPID, Flutter/Dart, Topics, `zb_push_key_`) |

---

## Full CLI Options

| Option | Description |
| :--- | :--- |
| `-i, --interactive` | Force interactive wizard mode |
| `-y, --yes` | Accept automatically without confirmation prompts |
| `-a, --all` | Select all skills from the catalog |
| `-s, --skills <slugs>` | Comma-separated list of skill slugs |
| `-t, --agents <ids>` | Target assistants: `antigravity`, `claude`, `cursor`, `codex`, `windsurf`, `copilot`, `all` |
| `-d, --dir <path>` | Custom destination directory |
| `--cwd <path>` | Target project root (default: current directory) |
| `--scope <project\|global>` | Install in current project (`./`) or globally (`~/`) |
| `-g, --global` | Shortcut for `--scope global` |
| `-f, --overwrite` | Overwrite existing skills without prompting |
| `--skip-existing` | Keep existing skills untouched |
| `--clean` | Remove local npm residues after installation (`node_modules`, `package.json`, lockfile) |
| `--no-clean` | Do not prompt for automatic npm cleanup after interactive install |
| `--dry-run` | Show planned actions without modifying disk |
| `--source <dir>` | Load a custom local skills catalog |
| `--json` | Structured JSON output |
| `-v, --version` | Print CLI version |
| `-h, --help` | Show full help |

---

## Programmatic Node.js API

```ts
import {
    discoverSkills,
    installSkills,
    resolveAgentDestination,
} from '@hacp0012/zenbase-skills';

const skills = discoverSkills();
const target = resolveAgentDestination('antigravity', process.cwd(), 'project');

const results = await installSkills({
    skills,
    targets: [target],
    conflictStrategy: 'overwrite',
});
```

---

## Development & Publishing (Zenbase Monorepo)

Canonical skills live in `resources/skills/` at the repository root. The `build` script automatically syncs `resources/skills/*` into `sdks/skills-cli/skills/` before compiling TypeScript:

```bash
npm --prefix sdks/skills-cli run build
npm --prefix sdks/skills-cli test
npm --prefix sdks/skills-cli publish --access public
```
