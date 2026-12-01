import path from 'node:path';
import type { CliCommand, InstallScope, ParsedCliArgs } from './types.js';

function splitCsv(value: string): string[] {
    return value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
    let command: CliCommand = 'install';
    let commandSet = false;
    let interactive = false;
    let yes = false;
    let all = false;
    const skills: string[] = [];
    const agents: string[] = [];
    const customDirs: string[] = [];
    let cwd = process.cwd();
    let scope: InstallScope = 'project';
    let conflict: ParsedCliArgs['conflict'] = null;
    let dryRun = false;
    let clean = false;
    let noClean = false;
    let sourceDir: string | null = null;
    let json = false;
    const unknownFlags: string[] = [];

    const readValue = (index: number, inlineValue?: string): { value: string; nextIndex: number } => {
        if (inlineValue !== undefined) {
            return { value: inlineValue, nextIndex: index };
        }
        const next = argv[index + 1];
        if (next === undefined || next.startsWith('-')) {
            return { value: '', nextIndex: index };
        }
        return { value: next, nextIndex: index + 1 };
    };

    for (let i = 0; i < argv.length; i += 1) {
        const rawArg = argv[i]!;

        if (!rawArg.startsWith('-')) {
            if (!commandSet) {
                const lower = rawArg.toLowerCase();
                if (lower === 'install' || lower === 'add') {
                    command = 'install';
                    commandSet = true;
                    continue;
                }
                if (lower === 'list' || lower === 'ls') {
                    command = 'list';
                    commandSet = true;
                    continue;
                }
                if (lower === 'status') {
                    command = 'status';
                    commandSet = true;
                    continue;
                }
                if (lower === 'uninstall' || lower === 'remove' || lower === 'rm') {
                    command = 'uninstall';
                    commandSet = true;
                    continue;
                }
                if (lower === 'clean' || lower === 'cleanup') {
                    command = 'clean';
                    commandSet = true;
                    continue;
                }
                if (lower === 'help') {
                    command = 'help';
                    commandSet = true;
                    continue;
                }
            }

            // Treat extra positional tokens as skill slugs (e.g. `zenbase-skills add zenbase-sdk-integration`)
            skills.push(...splitCsv(rawArg));
            continue;
        }

        const eqIdx = rawArg.indexOf('=');
        const flag = eqIdx === -1 ? rawArg : rawArg.slice(0, eqIdx);
        const inlineValue = eqIdx === -1 ? undefined : rawArg.slice(eqIdx + 1);

        switch (flag) {
            case '-h':
            case '--help':
                command = 'help';
                commandSet = true;
                break;

            case '-v':
            case '--version':
                command = 'version';
                commandSet = true;
                break;

            case '-i':
            case '--interactive':
                interactive = true;
                break;

            case '-y':
            case '--yes':
                yes = true;
                break;

            case '-a':
            case '--all':
                all = true;
                break;

            case '-s':
            case '--skill':
            case '--skills': {
                const { value, nextIndex } = readValue(i, inlineValue);
                i = nextIndex;
                skills.push(...splitCsv(value));
                break;
            }

            case '-t':
            case '--agent':
            case '--agents':
            case '--target':
            case '--targets': {
                const { value, nextIndex } = readValue(i, inlineValue);
                i = nextIndex;
                agents.push(...splitCsv(value.toLowerCase()));
                break;
            }

            case '-d':
            case '--dir':
            case '--dest': {
                const { value, nextIndex } = readValue(i, inlineValue);
                i = nextIndex;
                if (value) {
                    customDirs.push(value);
                }
                break;
            }

            case '--cwd': {
                const { value, nextIndex } = readValue(i, inlineValue);
                i = nextIndex;
                if (value) {
                    cwd = path.resolve(value);
                }
                break;
            }

            case '--scope': {
                const { value, nextIndex } = readValue(i, inlineValue);
                i = nextIndex;
                if (value === 'global' || value === 'project') {
                    scope = value;
                } else {
                    unknownFlags.push(`--scope=${value}`);
                }
                break;
            }

            case '-g':
            case '--global':
                scope = 'global';
                break;

            case '-f':
            case '--force':
            case '--overwrite':
                conflict = 'overwrite';
                break;

            case '--skip-existing':
            case '--skip':
                conflict = 'skip';
                break;

            case '--dry-run':
                dryRun = true;
                break;

            case '--clean':
            case '--cleanup':
                clean = true;
                noClean = false;
                break;

            case '--no-clean':
                noClean = true;
                clean = false;
                break;

            case '--source': {
                const { value, nextIndex } = readValue(i, inlineValue);
                i = nextIndex;
                if (value) {
                    sourceDir = path.resolve(value);
                }
                break;
            }

            case '--json':
                json = true;
                break;

            default:
                unknownFlags.push(rawArg);
                break;
        }
    }

    return {
        command,
        interactive,
        yes,
        all,
        skills: [...new Set(skills)],
        agents: [...new Set(agents)],
        customDirs: [...new Set(customDirs)],
        cwd,
        scope,
        conflict,
        dryRun,
        clean,
        noClean,
        sourceDir,
        json,
        unknownFlags,
    };
}
