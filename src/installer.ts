import fs from 'node:fs';
import path from 'node:path';
import { computeDirectoryHash } from './catalog.js';
import type {
    ConflictStrategy,
    DestinationTarget,
    InstallActionResult,
    InstalledSkillState,
    InspectedTargetStatus,
    SkillMetadata,
    UninstallActionResult,
} from './types.js';

export interface RunInstallOptions {
    skills: SkillMetadata[];
    targets: DestinationTarget[];
    conflictStrategy: ConflictStrategy;
    dryRun?: boolean;
    onConflictPrompt?: (skill: SkillMetadata, target: DestinationTarget, destDir: string) => Promise<boolean>;
}

export interface RunUninstallOptions {
    skillSlugs: string[];
    targets: DestinationTarget[];
    dryRun?: boolean;
}

export async function installSkills(options: RunInstallOptions): Promise<InstallActionResult[]> {
    const results: InstallActionResult[] = [];
    const dryRun = Boolean(options.dryRun);

    for (const target of options.targets) {
        for (const skill of options.skills) {
            const destDir = path.join(target.baseDir, skill.slug);
            const alreadyExists = fs.existsSync(destDir);

            if (alreadyExists) {
                const existing = computeDirectoryHash(destDir);
                if (existing.hash === skill.contentHash) {
                    results.push({
                        skill: skill.slug,
                        targetId: target.id,
                        targetLabel: target.label,
                        destinationDir: destDir,
                        status: 'identical',
                        filesWritten: 0,
                    });
                    continue;
                }

                let shouldOverwrite = options.conflictStrategy === 'overwrite';

                if (options.conflictStrategy === 'skip') {
                    shouldOverwrite = false;
                } else if (options.conflictStrategy === 'prompt') {
                    if (options.onConflictPrompt) {
                        shouldOverwrite = await options.onConflictPrompt(skill, target, destDir);
                    } else {
                        shouldOverwrite = false;
                    }
                }

                if (!shouldOverwrite) {
                    results.push({
                        skill: skill.slug,
                        targetId: target.id,
                        targetLabel: target.label,
                        destinationDir: destDir,
                        status: 'skipped',
                        filesWritten: 0,
                    });
                    continue;
                }

                if (dryRun) {
                    results.push({
                        skill: skill.slug,
                        targetId: target.id,
                        targetLabel: target.label,
                        destinationDir: destDir,
                        status: 'would-update',
                        filesWritten: skill.fileCount,
                    });
                    continue;
                }

                fs.rmSync(destDir, { recursive: true, force: true });
                fs.mkdirSync(path.dirname(destDir), { recursive: true });
                fs.cpSync(skill.sourceDir, destDir, { recursive: true });

                results.push({
                    skill: skill.slug,
                    targetId: target.id,
                    targetLabel: target.label,
                    destinationDir: destDir,
                    status: 'updated',
                    filesWritten: skill.fileCount,
                });
                continue;
            }

            if (dryRun) {
                results.push({
                    skill: skill.slug,
                    targetId: target.id,
                    targetLabel: target.label,
                    destinationDir: destDir,
                    status: 'would-install',
                    filesWritten: skill.fileCount,
                });
                continue;
            }

            fs.mkdirSync(path.dirname(destDir), { recursive: true });
            fs.cpSync(skill.sourceDir, destDir, { recursive: true });

            results.push({
                skill: skill.slug,
                targetId: target.id,
                targetLabel: target.label,
                destinationDir: destDir,
                status: 'installed',
                filesWritten: skill.fileCount,
            });
        }
    }

    return results;
}

export function uninstallSkills(options: RunUninstallOptions): UninstallActionResult[] {
    const results: UninstallActionResult[] = [];
    const dryRun = Boolean(options.dryRun);

    for (const target of options.targets) {
        for (const slug of options.skillSlugs) {
            const destDir = path.join(target.baseDir, slug);

            if (!fs.existsSync(destDir)) {
                results.push({
                    skill: slug,
                    targetId: target.id,
                    targetLabel: target.label,
                    destinationDir: destDir,
                    status: 'not-found',
                });
                continue;
            }

            if (dryRun) {
                results.push({
                    skill: slug,
                    targetId: target.id,
                    targetLabel: target.label,
                    destinationDir: destDir,
                    status: 'would-remove',
                });
                continue;
            }

            fs.rmSync(destDir, { recursive: true, force: true });

            results.push({
                skill: slug,
                targetId: target.id,
                targetLabel: target.label,
                destinationDir: destDir,
                status: 'removed',
            });
        }
    }

    return results;
}

export function inspectInstalledSkills(
    catalog: SkillMetadata[],
    targets: DestinationTarget[],
): InspectedTargetStatus[] {
    return targets.map((target) => {
        const exists = fs.existsSync(target.baseDir);
        const skills: Record<string, InstalledSkillState> = {};

        for (const skill of catalog) {
            const destDir = path.join(target.baseDir, skill.slug);
            if (!fs.existsSync(destDir)) {
                skills[skill.slug] = 'missing';
                continue;
            }

            const existing = computeDirectoryHash(destDir);
            skills[skill.slug] = existing.hash === skill.contentHash ? 'up-to-date' : 'outdated';
        }

        return {
            targetId: target.id,
            targetLabel: target.label,
            baseDir: target.baseDir,
            exists,
            skills,
        };
    });
}
