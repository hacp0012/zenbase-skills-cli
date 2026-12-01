import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
    AgentTarget,
    BuiltinAgentId,
    DestinationTarget,
    InstallScope,
    SkillMetadata,
} from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const AGENT_TARGETS: readonly AgentTarget[] = [
    {
        id: 'antigravity',
        name: 'Antigravity / Agents Standard',
        projectDir: '.agents/skills',
        globalDir: '.agents/skills',
        detectMarkers: ['.agents'],
        description: 'Découverte automatique à la racine du workspace (partageable via Git).',
    },
    {
        id: 'claude',
        name: 'Claude Code',
        projectDir: '.claude/skills',
        globalDir: '.claude/skills',
        detectMarkers: ['.claude', 'CLAUDE.md'],
        description: 'Chargement progressif dans les projets Claude Code.',
    },
    {
        id: 'cursor',
        name: 'Cursor',
        projectDir: '.cursor/skills',
        globalDir: '.cursor/skills',
        detectMarkers: ['.cursor', '.cursorrules'],
        description: 'Activé automatiquement selon le contexte du prompt dans Cursor.',
    },
    {
        id: 'codex',
        name: 'OpenAI Codex',
        projectDir: '.codex/skills',
        globalDir: '.codex/skills',
        detectMarkers: ['.codex'],
        description: 'Répertoire de skills natif pour Codex CLI / IDE.',
    },
    {
        id: 'windsurf',
        name: 'Windsurf',
        projectDir: '.windsurf/skills',
        globalDir: '.windsurf/skills',
        detectMarkers: ['.windsurf', '.windsurfrules'],
        description: 'Skills et workflows pour Windsurf Cascade.',
    },
    {
        id: 'copilot',
        name: 'GitHub Copilot',
        projectDir: '.github/skills',
        globalDir: '.copilot/skills',
        detectMarkers: ['.github/copilot-instructions.md', '.github/skills'],
        description: 'Intégration des skills dans les dépôts GitHub Copilot.',
    },
] as const;

const KNOWN_SKILL_LABELS: Record<string, { title: string; summary: string }> = {
    'zenbase-sdk-integration': {
        title: 'Intégration @hacp0012/zenbase-sdk',
        summary: 'Client JS/TS/Node/Web, séparation zb_pub_/zb_sec_, CRUD JSON1, Auth, Storage & ZenbaseBlob.',
    },
    'zenbase-web-functions': {
        title: 'Web Functions Serverless (JS & PHP)',
        summary: 'Edge Functions JavaScript (worker_threads) & PHP 8.5, API event/context, sandbox 5 s et déploiement MCP.',
    },
    'zenbase-mcp-workflow': {
        title: 'Workflow opérationnel MCP',
        summary: 'Découverte zenbase://, outils MCP, permissions granulaires et garde-fous avant actions destructrices.',
    },
    'zenbase-realtime-push': {
        title: 'Realtime (WS/SSE) & Zenbase Push',
        summary: 'DB Events, Presence, Broadcast et Push souverain (VAPID, zenbase-sw.js, Flutter/Dart, Topics, zb_push_key_).',
    },
};

export function getBundledSkillsDir(): string {
    const bundled = path.resolve(__dirname, '../skills');
    if (fs.existsSync(bundled)) {
        return bundled;
    }

    const monorepoSource = path.resolve(__dirname, '../../../resources/skills');
    if (fs.existsSync(monorepoSource)) {
        return monorepoSource;
    }

    return bundled;
}

export function getPackageVersion(): string {
    const pkgPath = path.resolve(__dirname, '../package.json');
    try {
        const raw = fs.readFileSync(pkgPath, 'utf8');
        const parsed = JSON.parse(raw) as { version?: string };
        return parsed.version ?? '1.0.0';
    } catch {
        return '1.0.0';
    }
}

export function parseSkillFrontmatter(markdown: string): { name?: string; description?: string } {
    const normalized = markdown.replace(/\r\n/g, '\n');
    if (!normalized.startsWith('---\n')) {
        return {};
    }

    const endIdx = normalized.indexOf('\n---\n', 4);
    if (endIdx === -1) {
        return {};
    }

    const block = normalized.slice(4, endIdx);
    const lines = block.split('\n');
    const result: Record<string, string> = {};

    let currentKey: string | null = null;
    let buffer: string[] = [];

    const flush = (): void => {
        if (currentKey !== null) {
            result[currentKey] = buffer.join(' ').replace(/\s+/g, ' ').trim();
            currentKey = null;
            buffer = [];
        }
    };

    for (const line of lines) {
        const keyMatch = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line);
        if (keyMatch && !line.startsWith(' ') && !line.startsWith('\t')) {
            flush();
            const key = keyMatch[1];
            const rawVal = (keyMatch[2] ?? '').trim();

            if (rawVal === '>' || rawVal === '>-' || rawVal === '|' || rawVal === '|-') {
                currentKey = key ?? null;
                buffer = [];
            } else if (key) {
                result[key] = rawVal.replace(/^['"]|['"]$/g, '');
            }
            continue;
        }

        if (currentKey !== null) {
            const trimmed = line.trim();
            if (trimmed.length > 0) {
                buffer.push(trimmed);
            }
        }
    }

    flush();

    return {
        name: result.name,
        description: result.description,
    };
}

export function computeDirectoryHash(dirPath: string): { hash: string; fileCount: number } {
    const hash = crypto.createHash('sha256');
    let fileCount = 0;

    const walk = (currentDir: string): void => {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true }).sort((a, b) =>
            a.name.localeCompare(b.name),
        );

        for (const entry of entries) {
            const fullPath = path.join(currentDir, entry.name);
            const relPath = path.relative(dirPath, fullPath).replace(/\\/g, '/');

            if (entry.isDirectory()) {
                hash.update(`dir:${relPath}\n`);
                walk(fullPath);
            } else if (entry.isFile()) {
                fileCount += 1;
                hash.update(`file:${relPath}\n`);
                const content = fs.readFileSync(fullPath);
                hash.update(content);
                hash.update('\n');
            }
        }
    };

    if (fs.existsSync(dirPath)) {
        walk(dirPath);
    }

    return { hash: hash.digest('hex'), fileCount };
}

export function discoverSkills(sourceDir?: string): SkillMetadata[] {
    const rootDir = sourceDir ? path.resolve(sourceDir) : getBundledSkillsDir();

    if (!fs.existsSync(rootDir)) {
        throw new Error(`Répertoire source des skills introuvable : ${rootDir}`);
    }

    const entries = fs
        .readdirSync(rootDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .sort((a, b) => a.name.localeCompare(b.name));

    const skills: SkillMetadata[] = [];

    for (const entry of entries) {
        const skillDir = path.join(rootDir, entry.name);
        const skillFilePath = path.join(skillDir, 'SKILL.md');

        if (!fs.existsSync(skillFilePath)) {
            continue;
        }

        const content = fs.readFileSync(skillFilePath, 'utf8');
        const frontmatter = parseSkillFrontmatter(content);
        const slug = entry.name;
        const known = KNOWN_SKILL_LABELS[slug];

        const headingMatch = /^#\s+(.+)$/m.exec(content);
        const derivedTitle = known?.title ?? headingMatch?.[1]?.trim() ?? frontmatter.name ?? slug;
        const fullDescription =
            frontmatter.description ??
            known?.summary ??
            `Skill Zenbase (${slug})`;
        const summary =
            known?.summary ??
            (fullDescription.length > 105 ? `${fullDescription.slice(0, 102)}...` : fullDescription);

        const { hash, fileCount } = computeDirectoryHash(skillDir);

        skills.push({
            slug,
            title: derivedTitle,
            description: fullDescription,
            summary,
            sourceDir: skillDir,
            skillFilePath,
            contentHash: hash,
            fileCount,
        });
    }

    return skills;
}

export function detectExistingAgents(projectDir: string): BuiltinAgentId[] {
    const detected: BuiltinAgentId[] = [];

    for (const agent of AGENT_TARGETS) {
        const hasMarker = agent.detectMarkers.some((marker) =>
            fs.existsSync(path.join(projectDir, marker)),
        );

        if (hasMarker) {
            detected.push(agent.id);
        }
    }

    return detected;
}

export function resolveAgentDestination(
    agentId: BuiltinAgentId,
    projectDir: string,
    scope: InstallScope,
): DestinationTarget {
    const agent = AGENT_TARGETS.find((item) => item.id === agentId);
    if (!agent) {
        throw new Error(`Agent inconnu : ${agentId}`);
    }

    const baseDir =
        scope === 'global'
            ? path.join(os.homedir(), agent.globalDir)
            : path.resolve(projectDir, agent.projectDir);

    return {
        id: agent.id,
        label: agent.name,
        baseDir,
    };
}

export function resolveCustomDestination(customPath: string, projectDir: string): DestinationTarget {
    const resolved = path.isAbsolute(customPath)
        ? customPath
        : path.resolve(projectDir, customPath);

    return {
        id: `custom:${customPath}`,
        label: `Chemin personnalisé (${customPath})`,
        baseDir: resolved,
    };
}
