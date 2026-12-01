import fs from 'node:fs';
import path from 'node:path';
import type {
    CleanNpmResult,
    NpmArtifactsInspection,
    NpmCleanupAction,
    NpmCleanupMode,
} from './types.js';

export const CLI_PACKAGE_NAME = '@hacp0012/zenbase-skills';

const DEPENDENCY_FIELDS = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
] as const;

const REAL_PROJECT_KEYS = [
    'name',
    'version',
    'scripts',
    'main',
    'module',
    'bin',
    'exports',
    'workspaces',
    'type',
    'private',
    'imports',
    'engines',
] as const;

function safeReadJson(filePath: string): Record<string, unknown> | null {
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw) as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    }
}

function checkNodeModulesOnlyHasCli(nodeModulesDir: string): boolean {
    if (!fs.existsSync(nodeModulesDir)) {
        return false;
    }

    let entries: string[];
    try {
        entries = fs.readdirSync(nodeModulesDir);
    } catch {
        return false;
    }

    let foundCliScope = false;

    for (const entry of entries) {
        if (entry === '.bin' || entry === '.package-lock.json' || entry === '.cache') {
            continue;
        }

        if (entry === '@hacp0012') {
            const scopeDir = path.join(nodeModulesDir, entry);
            let scopedEntries: string[];
            try {
                scopedEntries = fs.readdirSync(scopeDir);
            } catch {
                return false;
            }
            const nonCliScoped = scopedEntries.filter((name) => name !== 'zenbase-skills');
            if (nonCliScoped.length > 0) {
                return false;
            }
            if (scopedEntries.includes('zenbase-skills')) {
                foundCliScope = true;
            }
            continue;
        }

        return false;
    }

    return foundCliScope;
}

/**
 * Inspect a target directory for local npm installation artifacts left behind by
 * `npm install @hacp0012/zenbase-skills` (e.g. inside Flutter, Dart, PHP, or Python projects).
 */
export function inspectNpmArtifacts(cwd: string): NpmArtifactsInspection {
    const rootDir = path.resolve(cwd);
    const packageJsonPath = path.join(rootDir, 'package.json');
    const packageLockPath = path.join(rootDir, 'package-lock.json');
    const nodeModulesDir = path.join(rootDir, 'node_modules');
    const cliPackageDir = path.join(nodeModulesDir, '@hacp0012', 'zenbase-skills');

    const hasPackageJson = fs.existsSync(packageJsonPath);
    const hasPackageLock = fs.existsSync(packageLockPath);
    const hasNodeModules = fs.existsSync(nodeModulesDir);
    const hasCliInNodeModules = fs.existsSync(cliPackageDir);

    let hasCliInPackageJson = false;
    let hasOtherDependencies = false;
    let hasRealProjectFields = false;

    if (hasPackageJson) {
        const pkg = safeReadJson(packageJsonPath);
        if (pkg === null) {
            // Unparseable package.json: treat conservatively as a real project file
            hasRealProjectFields = true;
        } else {
            for (const key of REAL_PROJECT_KEYS) {
                if (pkg[key] !== undefined) {
                    hasRealProjectFields = true;
                    break;
                }
            }

            for (const depField of DEPENDENCY_FIELDS) {
                const section = pkg[depField];
                if (!section || typeof section !== 'object' || Array.isArray(section)) {
                    continue;
                }
                for (const depName of Object.keys(section as Record<string, unknown>)) {
                    if (depName === CLI_PACKAGE_NAME) {
                        hasCliInPackageJson = true;
                    } else {
                        hasOtherDependencies = true;
                    }
                }
            }
        }
    }

    const nodeModulesOnlyHasCli = checkNodeModulesOnlyHasCli(nodeModulesDir);

    let mode: NpmCleanupMode = 'none';

    if (hasPackageJson && hasCliInPackageJson && !hasOtherDependencies && !hasRealProjectFields) {
        mode = 'full-remove';
    } else if (!hasPackageJson && hasCliInNodeModules && nodeModulesOnlyHasCli) {
        mode = 'full-remove';
    } else if (hasCliInPackageJson || hasCliInNodeModules) {
        mode = 'package-only';
    }

    return {
        cwd: rootDir,
        mode,
        hasPackageJson,
        hasPackageLock,
        hasNodeModules,
        hasCliInPackageJson,
        hasCliInNodeModules,
        isRealNodeProject: hasOtherDependencies || hasRealProjectFields,
    };
}

function removePathSafe(targetPath: string): void {
    fs.rmSync(targetPath, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
    });
}

function removeCliBinShims(nodeModulesDir: string, dryRun: boolean, actions: NpmCleanupAction[]): void {
    const binDir = path.join(nodeModulesDir, '.bin');
    if (!fs.existsSync(binDir)) {
        return;
    }

    let entries: string[];
    try {
        entries = fs.readdirSync(binDir);
    } catch {
        return;
    }

    for (const entry of entries) {
        if (entry === 'zenbase-skills' || entry.startsWith('zenbase-skills.')) {
            const fullPath = path.join(binDir, entry);
            if (!dryRun) {
                removePathSafe(fullPath);
            }
            actions.push({
                path: fullPath,
                kind: 'bin-shim',
                status: dryRun ? 'would-remove' : 'removed',
            });
        }
    }
}

export interface CleanNpmArtifactsOptions {
    cwd: string;
    dryRun?: boolean;
}

/**
 * Safely remove local npm installation residues of `@hacp0012/zenbase-skills`:
 * - In non-Node projects (e.g. Flutter) where `package.json` was only created to hold
 *   `@hacp0012/zenbase-skills`, removes `node_modules/`, `package.json`, and `package-lock.json`.
 * - In real Node.js projects, preserves `package.json`, `package-lock.json`, and all other
 *   packages while stripping only `@hacp0012/zenbase-skills` from `package.json` and `node_modules/`.
 */
export function cleanNpmArtifacts(options: CleanNpmArtifactsOptions): CleanNpmResult {
    const dryRun = Boolean(options.dryRun);
    const inspection = inspectNpmArtifacts(options.cwd);
    const actions: NpmCleanupAction[] = [];

    if (inspection.mode === 'none') {
        return {
            cwd: inspection.cwd,
            mode: 'none',
            dryRun,
            actions,
        };
    }

    const packageJsonPath = path.join(inspection.cwd, 'package.json');
    const packageLockPath = path.join(inspection.cwd, 'package-lock.json');
    const nodeModulesDir = path.join(inspection.cwd, 'node_modules');
    const scopeDir = path.join(nodeModulesDir, '@hacp0012');
    const cliPackageDir = path.join(scopeDir, 'zenbase-skills');

    if (inspection.mode === 'full-remove') {
        if (inspection.hasNodeModules) {
            if (!dryRun) {
                removePathSafe(nodeModulesDir);
            }
            actions.push({
                path: nodeModulesDir,
                kind: 'node_modules',
                status: dryRun ? 'would-remove' : 'removed',
            });
        }

        if (inspection.hasPackageJson) {
            if (!dryRun) {
                removePathSafe(packageJsonPath);
            }
            actions.push({
                path: packageJsonPath,
                kind: 'package.json',
                status: dryRun ? 'would-remove' : 'removed',
            });
        }

        if (inspection.hasPackageLock) {
            if (!dryRun) {
                removePathSafe(packageLockPath);
            }
            actions.push({
                path: packageLockPath,
                kind: 'package-lock.json',
                status: dryRun ? 'would-remove' : 'removed',
            });
        }

        return {
            cwd: inspection.cwd,
            mode: 'full-remove',
            dryRun,
            actions,
        };
    }

    // package-only mode: real Node.js project — remove ONLY @hacp0012/zenbase-skills
    if (inspection.hasCliInPackageJson && inspection.hasPackageJson) {
        const pkg = safeReadJson(packageJsonPath);
        if (pkg) {
            let modified = false;
            for (const depField of DEPENDENCY_FIELDS) {
                const section = pkg[depField];
                if (section && typeof section === 'object' && !Array.isArray(section)) {
                    const record = section as Record<string, unknown>;
                    if (CLI_PACKAGE_NAME in record) {
                        delete record[CLI_PACKAGE_NAME];
                        modified = true;
                        if (Object.keys(record).length === 0) {
                            delete pkg[depField];
                        }
                    }
                }
            }

            if (modified) {
                if (!dryRun) {
                    fs.writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
                }
                actions.push({
                    path: packageJsonPath,
                    kind: 'package.json',
                    status: dryRun ? 'would-update' : 'updated',
                });
            }
        }
    }

    if (inspection.hasCliInNodeModules) {
        if (!dryRun) {
            removePathSafe(cliPackageDir);
            try {
                if (fs.existsSync(scopeDir) && fs.readdirSync(scopeDir).length === 0) {
                    fs.rmdirSync(scopeDir);
                }
            } catch {
                // Ignore if scope directory cannot be removed
            }
        }
        actions.push({
            path: cliPackageDir,
            kind: 'cli-package',
            status: dryRun ? 'would-remove' : 'removed',
        });

        removeCliBinShims(nodeModulesDir, dryRun, actions);
    }

    return {
        cwd: inspection.cwd,
        mode: 'package-only',
        dryRun,
        actions,
    };
}
