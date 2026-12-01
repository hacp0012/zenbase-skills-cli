import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const packageRoot = path.resolve(__dirname, '..');
const sourceSkillsDir = path.resolve(packageRoot, '../../resources/skills');
const targetSkillsDir = path.resolve(packageRoot, 'skills');

if (!fs.existsSync(sourceSkillsDir)) {
    if (fs.existsSync(targetSkillsDir)) {
        console.log('[zenbase-skills] Using pre-bundled skills/ directory.');
        process.exit(0);
    }
    console.error(`[zenbase-skills] Source skills directory not found: ${sourceSkillsDir}`);
    process.exit(1);
}

fs.rmSync(targetSkillsDir, { recursive: true, force: true });
fs.mkdirSync(targetSkillsDir, { recursive: true });

const entries = fs.readdirSync(sourceSkillsDir, { withFileTypes: true });
let copiedCount = 0;

for (const entry of entries) {
    if (!entry.isDirectory()) {
        continue;
    }

    const srcSkillDir = path.join(sourceSkillsDir, entry.name);
    const skillMdPath = path.join(srcSkillDir, 'SKILL.md');

    if (!fs.existsSync(skillMdPath)) {
        continue;
    }

    const dstSkillDir = path.join(targetSkillsDir, entry.name);
    fs.cpSync(srcSkillDir, dstSkillDir, { recursive: true });
    copiedCount += 1;
}

console.log(`[zenbase-skills] Synced ${copiedCount} skill(s) into ${path.relative(packageRoot, targetSkillsDir)}/`);
