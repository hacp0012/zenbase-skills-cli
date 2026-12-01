import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { discoverSkills, parseSkillFrontmatter } from '../dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const cliPath = path.resolve(__dirname, '../dist/cli.js');

function makeTempProject() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'zenbase-skills-test-'));
}

function runCli(args, options = {}) {
    return spawnSync(process.execPath, [cliPath, ...args], {
        encoding: 'utf8',
        ...options,
    });
}

test('discoverSkills loads all 4 bundled Zenbase skills with valid YAML frontmatter', () => {
    const skills = discoverSkills();
    const slugs = skills.map((s) => s.slug).sort();

    assert.deepEqual(slugs, [
        'zenbase-mcp-workflow',
        'zenbase-realtime-push',
        'zenbase-sdk-integration',
        'zenbase-web-functions',
    ]);

    for (const skill of skills) {
        assert.ok(skill.title.length > 0);
        assert.ok(skill.description.length > 20);
        assert.ok(skill.contentHash.length === 64);
        assert.ok(skill.fileCount >= 1);
    }
});

test('parseSkillFrontmatter parses folded YAML blocks accurately', () => {
    const parsed = parseSkillFrontmatter(
        `---\nname: sample-skill\ndescription: >-\n  First line of description\n  second line here.\n---\n# Title\n`,
    );

    assert.equal(parsed.name, 'sample-skill');
    assert.equal(parsed.description, 'First line of description second line here.');
});

test('list --json outputs full catalog and supported AI agents', () => {
    const res = runCli(['list', '--json']);
    assert.equal(res.status, 0, res.stderr);

    const payload = JSON.parse(res.stdout);
    assert.equal(payload.count, 4);
    assert.ok(payload.agents.some((a) => a.id === 'antigravity' && a.projectDir === '.agents/skills'));
    assert.ok(payload.agents.some((a) => a.id === 'claude' && a.projectDir === '.claude/skills'));
    assert.ok(payload.agents.some((a) => a.id === 'cursor' && a.projectDir === '.cursor/skills'));
});

test('direct automated install copies all skills for multiple agents and is idempotent', () => {
    const tmp = makeTempProject();
    try {
        const first = runCli([
            '--all',
            '--agents',
            'antigravity,claude',
            '--cwd',
            tmp,
            '--yes',
            '--json',
        ]);
        assert.equal(first.status, 0, first.stderr);

        const firstJson = JSON.parse(first.stdout);
        assert.equal(firstJson.results.length, 8);
        assert.ok(firstJson.results.every((r) => r.status === 'installed'));

        assert.ok(fs.existsSync(path.join(tmp, '.agents/skills/zenbase-sdk-integration/SKILL.md')));
        assert.ok(fs.existsSync(path.join(tmp, '.claude/skills/zenbase-realtime-push/SKILL.md')));

        // Second run must detect all 8 as identical
        const second = runCli([
            '--all',
            '--agents',
            'antigravity,claude',
            '--cwd',
            tmp,
            '--yes',
            '--json',
        ]);
        assert.equal(second.status, 0, second.stderr);
        const secondJson = JSON.parse(second.stdout);
        assert.ok(secondJson.results.every((r) => r.status === 'identical'));
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('conflict handling respects --skip-existing and --overwrite, and status detects outdated skills', () => {
    const tmp = makeTempProject();
    try {
        const targetSkillFile = path.join(tmp, '.cursor/skills/zenbase-sdk-integration/SKILL.md');

        runCli(['--skills', 'zenbase-sdk-integration', '--agents', 'cursor', '--cwd', tmp, '--yes']);
        fs.writeFileSync(targetSkillFile, '# Local custom edit\n', 'utf8');

        // status should detect outdated
        const statusRes = runCli(['status', '--agents', 'cursor', '--cwd', tmp, '--json']);
        assert.equal(statusRes.status, 0);
        const statusJson = JSON.parse(statusRes.stdout);
        assert.equal(statusJson.targets[0].skills['zenbase-sdk-integration'], 'outdated');

        // --skip-existing keeps local edit
        const skipRes = runCli([
            '--skills',
            'zenbase-sdk-integration',
            '--agents',
            'cursor',
            '--cwd',
            tmp,
            '--skip-existing',
            '--yes',
            '--json',
        ]);
        assert.equal(skipRes.status, 0);
        assert.equal(JSON.parse(skipRes.stdout).results[0].status, 'skipped');
        assert.equal(fs.readFileSync(targetSkillFile, 'utf8'), '# Local custom edit\n');

        // --overwrite restores latest bundled skill
        const overwriteRes = runCli([
            '--skills',
            'zenbase-sdk-integration',
            '--agents',
            'cursor',
            '--cwd',
            tmp,
            '--overwrite',
            '--yes',
            '--json',
        ]);
        assert.equal(overwriteRes.status, 0);
        assert.equal(JSON.parse(overwriteRes.stdout).results[0].status, 'updated');
        assert.ok(fs.readFileSync(targetSkillFile, 'utf8').includes('zenbase-sdk-integration'));
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('--dry-run reports planned changes without writing files to disk', () => {
    const tmp = makeTempProject();
    try {
        const res = runCli([
            '--skills',
            'zenbase-web-functions',
            '--dir',
            'custom-skills',
            '--cwd',
            tmp,
            '--dry-run',
            '--yes',
            '--json',
        ]);
        assert.equal(res.status, 0, res.stderr);

        const parsed = JSON.parse(res.stdout);
        assert.equal(parsed.dryRun, true);
        assert.equal(parsed.results[0].status, 'would-install');
        assert.equal(fs.existsSync(path.join(tmp, 'custom-skills')), false);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('uninstall removes only selected Zenbase skills and preserves unrelated user skills', () => {
    const tmp = makeTempProject();
    try {
        const customUserSkill = path.join(tmp, '.agents/skills/my-custom-skill/SKILL.md');
        fs.mkdirSync(path.dirname(customUserSkill), { recursive: true });
        fs.writeFileSync(customUserSkill, '# My own skill\n', 'utf8');

        runCli(['--all', '--agents', 'antigravity', '--cwd', tmp, '--yes']);

        const rmRes = runCli([
            'uninstall',
            '--skills',
            'zenbase-mcp-workflow',
            '--agents',
            'antigravity',
            '--cwd',
            tmp,
            '--yes',
            '--json',
        ]);
        assert.equal(rmRes.status, 0, rmRes.stderr);
        assert.equal(JSON.parse(rmRes.stdout).results[0].status, 'removed');

        assert.equal(fs.existsSync(path.join(tmp, '.agents/skills/zenbase-mcp-workflow')), false);
        assert.equal(fs.existsSync(path.join(tmp, '.agents/skills/zenbase-sdk-integration')), true);
        assert.equal(fs.existsSync(customUserSkill), true);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('interactive fallback mode (piped stdin) guides user through prompts and installs selected skills', () => {
    const tmp = makeTempProject();
    try {
        // Inputs:
        // 1) Scope: "1" (project)
        // 2) Agents: "1" (antigravity)
        // 3) Skills: "1,3" (zenbase-mcp-workflow, zenbase-sdk-integration)
        // 4) Confirm: "o"
        const res = runCli(['--interactive', '--cwd', tmp], {
            input: '1\n1\n1,3\no\n',
        });

        assert.equal(res.status, 0, res.stderr);
        assert.ok(fs.existsSync(path.join(tmp, '.agents/skills/zenbase-mcp-workflow/SKILL.md')));
        assert.ok(fs.existsSync(path.join(tmp, '.agents/skills/zenbase-sdk-integration/SKILL.md')));
        assert.equal(fs.existsSync(path.join(tmp, '.agents/skills/zenbase-web-functions/SKILL.md')), false);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('invalid skill or unknown flag exits with non-zero code', () => {
    const badSkill = runCli(['--skills', 'non-existent-skill', '--agents', 'antigravity', '--yes']);
    assert.notEqual(badSkill.status, 0);
    assert.match(badSkill.stderr, /Skill\(s\) introuvable\(s\)/);

    const badFlag = runCli(['--totally-invalid-flag']);
    assert.notEqual(badFlag.status, 0);
    assert.match(badFlag.stderr, /option\(s\) inconnue\(s\)/);

    // Sanity check --version works via execFileSync
    const versionOut = execFileSync(process.execPath, [cliPath, '--version'], { encoding: 'utf8' }).trim();
    assert.match(versionOut, /^\d+\.\d+\.\d+/);
});

test('--clean removes node_modules, package.json and package-lock.json in non-Node projects (e.g. Flutter)', () => {
    const tmp = makeTempProject();
    try {
        // Simulate a Flutter project polluted by `npm i @hacp0012/zenbase-skills`
        fs.writeFileSync(path.join(tmp, 'pubspec.yaml'), 'name: my_flutter_app\n', 'utf8');
        fs.writeFileSync(
            path.join(tmp, 'package.json'),
            JSON.stringify({ dependencies: { '@hacp0012/zenbase-skills': '^1.0.0' } }, null, 2),
            'utf8',
        );
        fs.writeFileSync(path.join(tmp, 'package-lock.json'), '{"lockfileVersion":3}\n', 'utf8');
        fs.mkdirSync(path.join(tmp, 'node_modules/@hacp0012/zenbase-skills'), { recursive: true });
        fs.writeFileSync(path.join(tmp, 'node_modules/@hacp0012/zenbase-skills/index.js'), '', 'utf8');

        const res = runCli([
            '--skills',
            'zenbase-web-functions',
            '--agents',
            'antigravity',
            '--cwd',
            tmp,
            '--clean',
            '--yes',
            '--json',
        ]);
        assert.equal(res.status, 0, res.stderr);

        const payload = JSON.parse(res.stdout);
        assert.equal(payload.cleanup.mode, 'full-remove');
        assert.equal(payload.cleanup.actions.length, 3);

        // Skills & Flutter files remain intact; npm residues are gone
        assert.equal(fs.existsSync(path.join(tmp, '.agents/skills/zenbase-web-functions/SKILL.md')), true);
        assert.equal(fs.existsSync(path.join(tmp, 'pubspec.yaml')), true);
        assert.equal(fs.existsSync(path.join(tmp, 'node_modules')), false);
        assert.equal(fs.existsSync(path.join(tmp, 'package.json')), false);
        assert.equal(fs.existsSync(path.join(tmp, 'package-lock.json')), false);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('clean command preserves real Node.js project files and removes only @hacp0012/zenbase-skills', () => {
    const tmp = makeTempProject();
    try {
        fs.writeFileSync(
            path.join(tmp, 'package.json'),
            JSON.stringify(
                {
                    name: 'my-react-app',
                    scripts: { dev: 'vite' },
                    dependencies: {
                        react: '^19.0.0',
                        '@hacp0012/zenbase-skills': '^1.0.0',
                    },
                },
                null,
                2,
            ),
            'utf8',
        );
        fs.writeFileSync(path.join(tmp, 'package-lock.json'), '{"lockfileVersion":3}\n', 'utf8');
        fs.mkdirSync(path.join(tmp, 'node_modules/react'), { recursive: true });
        fs.mkdirSync(path.join(tmp, 'node_modules/@hacp0012/zenbase-skills'), { recursive: true });
        fs.mkdirSync(path.join(tmp, 'node_modules/.bin'), { recursive: true });
        fs.writeFileSync(path.join(tmp, 'node_modules/.bin/zenbase-skills'), '', 'utf8');

        // Dry run first: nothing modified
        const dryRes = runCli(['clean', '--cwd', tmp, '--dry-run', '--yes', '--json']);
        assert.equal(dryRes.status, 0, dryRes.stderr);
        const dryJson = JSON.parse(dryRes.stdout);
        assert.equal(dryJson.mode, 'package-only');
        assert.equal(fs.existsSync(path.join(tmp, 'node_modules/@hacp0012/zenbase-skills')), true);

        // Actual clean
        const cleanRes = runCli(['clean', '--cwd', tmp, '--yes', '--json']);
        assert.equal(cleanRes.status, 0, cleanRes.stderr);
        const cleanJson = JSON.parse(cleanRes.stdout);
        assert.equal(cleanJson.mode, 'package-only');

        assert.equal(fs.existsSync(path.join(tmp, 'package.json')), true);
        assert.equal(fs.existsSync(path.join(tmp, 'package-lock.json')), true);
        assert.equal(fs.existsSync(path.join(tmp, 'node_modules/react')), true);
        assert.equal(fs.existsSync(path.join(tmp, 'node_modules/@hacp0012/zenbase-skills')), false);
        assert.equal(fs.existsSync(path.join(tmp, 'node_modules/.bin/zenbase-skills')), false);

        const updatedPkg = JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8'));
        assert.equal(updatedPkg.dependencies.react, '^19.0.0');
        assert.equal(updatedPkg.dependencies['@hacp0012/zenbase-skills'], undefined);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});
