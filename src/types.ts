export type InstallScope = 'project' | 'global';

export type ConflictStrategy = 'overwrite' | 'skip' | 'prompt';

export type BuiltinAgentId =
    | 'antigravity'
    | 'claude'
    | 'cursor'
    | 'codex'
    | 'windsurf'
    | 'copilot';

export interface AgentTarget {
    id: BuiltinAgentId;
    name: string;
    projectDir: string;
    globalDir: string;
    detectMarkers: string[];
    description: string;
}

export interface SkillMetadata {
    slug: string;
    title: string;
    description: string;
    summary: string;
    sourceDir: string;
    skillFilePath: string;
    contentHash: string;
    fileCount: number;
}

export interface DestinationTarget {
    id: string;
    label: string;
    baseDir: string;
}

export type SkillInstallStatus =
    | 'installed'
    | 'updated'
    | 'identical'
    | 'skipped'
    | 'would-install'
    | 'would-update';

export interface InstallActionResult {
    skill: string;
    targetId: string;
    targetLabel: string;
    destinationDir: string;
    status: SkillInstallStatus;
    filesWritten: number;
}

export interface UninstallActionResult {
    skill: string;
    targetId: string;
    targetLabel: string;
    destinationDir: string;
    status: 'removed' | 'not-found' | 'would-remove';
}

export type InstalledSkillState = 'up-to-date' | 'outdated' | 'missing';

export interface InspectedTargetStatus {
    targetId: string;
    targetLabel: string;
    baseDir: string;
    exists: boolean;
    skills: Record<string, InstalledSkillState>;
}

export type CliCommand = 'install' | 'list' | 'status' | 'uninstall' | 'clean' | 'help' | 'version';

export type NpmCleanupMode = 'none' | 'full-remove' | 'package-only';

export interface NpmArtifactsInspection {
    cwd: string;
    mode: NpmCleanupMode;
    hasPackageJson: boolean;
    hasPackageLock: boolean;
    hasNodeModules: boolean;
    hasCliInPackageJson: boolean;
    hasCliInNodeModules: boolean;
    isRealNodeProject: boolean;
}

export interface NpmCleanupAction {
    path: string;
    kind: 'node_modules' | 'package.json' | 'package-lock.json' | 'cli-package' | 'bin-shim';
    status: 'removed' | 'updated' | 'would-remove' | 'would-update';
}

export interface CleanNpmResult {
    cwd: string;
    mode: NpmCleanupMode;
    dryRun: boolean;
    actions: NpmCleanupAction[];
}

export interface ParsedCliArgs {
    command: CliCommand;
    interactive: boolean;
    yes: boolean;
    all: boolean;
    skills: string[];
    agents: string[];
    customDirs: string[];
    cwd: string;
    scope: InstallScope;
    conflict: ConflictStrategy | null;
    dryRun: boolean;
    clean: boolean;
    noClean: boolean;
    sourceDir: string | null;
    json: boolean;
    unknownFlags: string[];
}
