import readline from 'node:readline';
import { ansi } from './ansi.js';

export class PromptCancelledError extends Error {
    constructor() {
        super('Operation cancelled by user.');
        this.name = 'PromptCancelledError';
    }
}

export interface ChoiceOption<T extends string = string> {
    value: T;
    label: string;
    hint?: string;
    badge?: string;
    selected?: boolean;
}

function canUseRawMode(): boolean {
    return (
        Boolean(process.stdin.isTTY) &&
        Boolean(process.stdout.isTTY) &&
        typeof process.stdin.setRawMode === 'function'
    );
}

let pipedLines: string[] | null = null;
let pipedCursor = 0;

async function readPipedLine(question: string): Promise<string> {
    process.stdout.write(question);

    if (pipedLines === null) {
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve, reject) => {
            process.stdin.on('data', (chunk: Buffer | string) => {
                chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
            });
            process.stdin.once('end', () => resolve());
            process.stdin.once('error', (err) => reject(err));
            process.stdin.resume();
        });
        const full = Buffer.concat(chunks).toString('utf8').replace(/\r\n/g, '\n');
        pipedLines = full.split('\n');
        pipedCursor = 0;
    }

    const answer = pipedLines[pipedCursor] ?? '';
    pipedCursor += 1;
    process.stdout.write(`${answer}\n`);
    return answer;
}

async function askLine(question: string): Promise<string> {
    if (!process.stdin.isTTY) {
        return await readPipedLine(question);
    }

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    return await new Promise<string>((resolve, reject) => {
        const onSigInt = (): void => {
            rl.close();
            reject(new PromptCancelledError());
        };

        rl.once('SIGINT', onSigInt);
        rl.question(question, (answer) => {
            rl.removeListener('SIGINT', onSigInt);
            rl.close();
            resolve(answer);
        });
    });
}

function clearLines(count: number): void {
    if (count <= 0) {
        return;
    }

    process.stdout.write(`\x1b[${count}A\x1b[J`);
}

export async function selectPrompt<T extends string>(options: {
    message: string;
    choices: ChoiceOption<T>[];
    defaultIndex?: number;
}): Promise<T> {
    if (options.choices.length === 0) {
        throw new Error('No choices available for selection.');
    }

    const defaultIdx = Math.min(
        Math.max(options.defaultIndex ?? 0, 0),
        options.choices.length - 1,
    );

    if (!canUseRawMode()) {
        console.log(`\n${ansi.bold(ansi.emerald('?'))} ${ansi.bold(options.message)}`);
        options.choices.forEach((choice, idx) => {
            const marker = idx === defaultIdx ? ansi.emerald(' (default)') : '';
            const hint = choice.hint ? ansi.dim(` — ${choice.hint}`) : '';
            console.log(`  ${ansi.cyan(`${idx + 1}.`)} ${choice.label}${marker}${hint}`);
        });

        const raw = (
            await askLine(
                ansi.dim(`  Choice [1-${options.choices.length}] (default ${defaultIdx + 1}): `),
            )
        ).trim();
        if (raw === '') {
            return options.choices[defaultIdx]!.value;
        }

        const num = Number.parseInt(raw, 10);
        if (!Number.isNaN(num) && num >= 1 && num <= options.choices.length) {
            return options.choices[num - 1]!.value;
        }

        const byValue = options.choices.find((c) => c.value.toLowerCase() === raw.toLowerCase());
        if (byValue) {
            return byValue.value;
        }

        return options.choices[defaultIdx]!.value;
    }

    return await new Promise<T>((resolve, reject) => {
        let cursor = defaultIdx;
        let renderedLines = 0;

        const render = (finalized = false): void => {
            clearLines(renderedLines);

            if (finalized) {
                const chosen = options.choices[cursor]!;
                const line = `${ansi.emerald('✔')} ${ansi.bold(options.message)} ${ansi.cyan(chosen.label)}\n`;
                process.stdout.write(line);
                renderedLines = 0;
                return;
            }

            const lines: string[] = [];
            lines.push(
                `${ansi.emerald('?')} ${ansi.bold(options.message)} ${ansi.dim('(↑/↓ navigate, Enter confirm)')}`,
            );

            options.choices.forEach((choice, idx) => {
                const isActive = idx === cursor;
                const pointer = isActive ? ansi.emerald('❯') : ' ';
                const label = isActive ? ansi.bold(ansi.cyan(choice.label)) : choice.label;
                const badge = choice.badge ? ` ${choice.badge}` : '';
                const hint = choice.hint ? ` ${ansi.dim(choice.hint)}` : '';
                lines.push(`  ${pointer} ${label}${badge}${hint}`);
            });

            process.stdout.write(`${lines.join('\n')}\n`);
            renderedLines = lines.length;
        };

        readline.emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdout.write(ansi.hideCursor);

        const cleanup = (): void => {
            process.stdin.removeListener('keypress', onKeypress);
            try {
                process.stdin.setRawMode(false);
            } catch {
                // Ignore if already restored
            }
            process.stdin.pause();
            process.stdout.write(ansi.showCursor);
        };

        const onKeypress = (_str: string, key: readline.Key): void => {
            if (!key) {
                return;
            }

            if ((key.ctrl && key.name === 'c') || key.name === 'escape') {
                clearLines(renderedLines);
                cleanup();
                reject(new PromptCancelledError());
                return;
            }

            if (key.name === 'up' || key.name === 'k') {
                cursor = (cursor - 1 + options.choices.length) % options.choices.length;
                render(false);
                return;
            }

            if (key.name === 'down' || key.name === 'j') {
                cursor = (cursor + 1) % options.choices.length;
                render(false);
                return;
            }

            if (key.name === 'return' || key.name === 'enter') {
                render(true);
                cleanup();
                resolve(options.choices[cursor]!.value);
            }
        };

        process.stdin.on('keypress', onKeypress);
        render(false);
    });
}

export async function multiSelectPrompt<T extends string>(options: {
    message: string;
    choices: ChoiceOption<T>[];
    minSelected?: number;
}): Promise<T[]> {
    if (options.choices.length === 0) {
        return [];
    }

    const minSelected = options.minSelected ?? 1;
    const selectedSet = new Set<number>();
    options.choices.forEach((choice, idx) => {
        if (choice.selected) {
            selectedSet.add(idx);
        }
    });

    if (!canUseRawMode()) {
        console.log(`\n${ansi.bold(ansi.emerald('?'))} ${ansi.bold(options.message)}`);
        options.choices.forEach((choice, idx) => {
            const box = selectedSet.has(idx) ? ansi.emerald('[x]') : ansi.dim('[ ]');
            const badge = choice.badge ? ` ${choice.badge}` : '';
            const hint = choice.hint ? ansi.dim(` — ${choice.hint}`) : '';
            console.log(`  ${ansi.cyan(`${idx + 1}.`)} ${box} ${choice.label}${badge}${hint}`);
        });

        const defaultDisplay =
            selectedSet.size > 0
                ? [...selectedSet]
                      .sort((a, b) => a - b)
                      .map((i) => i + 1)
                      .join(',')
                : 'all';

        const raw = (
            await askLine(
                ansi.dim(`  Comma-separated numbers or "all" (default: ${defaultDisplay}): `),
            )
        ).trim();

        if (raw === '') {
            if (selectedSet.size > 0) {
                return [...selectedSet]
                    .sort((a, b) => a - b)
                    .map((idx) => options.choices[idx]!.value);
            }
            return options.choices.map((c) => c.value);
        }

        if (raw.toLowerCase() === 'all' || raw === '*') {
            return options.choices.map((c) => c.value);
        }

        const picked = new Set<T>();
        for (const token of raw.split(',').map((t) => t.trim()).filter(Boolean)) {
            const num = Number.parseInt(token, 10);
            if (!Number.isNaN(num) && num >= 1 && num <= options.choices.length) {
                picked.add(options.choices[num - 1]!.value);
            } else {
                const match = options.choices.find(
                    (c) => c.value.toLowerCase() === token.toLowerCase(),
                );
                if (match) {
                    picked.add(match.value);
                }
            }
        }

        return [...picked];
    }

    return await new Promise<T[]>((resolve, reject) => {
        let cursor = 0;
        let renderedLines = 0;
        let warningMsg = '';

        const render = (finalized = false): void => {
            clearLines(renderedLines);

            if (finalized) {
                const chosenLabels = [...selectedSet]
                    .sort((a, b) => a - b)
                    .map((idx) => options.choices[idx]!.label);
                const summary =
                    chosenLabels.length > 0 ? ansi.cyan(chosenLabels.join(', ')) : ansi.dim('none');
                process.stdout.write(`${ansi.emerald('✔')} ${ansi.bold(options.message)} ${summary}\n`);
                renderedLines = 0;
                return;
            }

            const lines: string[] = [];
            lines.push(
                `${ansi.emerald('?')} ${ansi.bold(options.message)} ${ansi.dim('(↑/↓ navigate, Space toggle, a all, Enter confirm)')}`,
            );

            options.choices.forEach((choice, idx) => {
                const isActive = idx === cursor;
                const isSelected = selectedSet.has(idx);
                const pointer = isActive ? ansi.emerald('❯') : ' ';
                const box = isSelected ? ansi.emerald('◉') : ansi.dim('◯');
                const label = isActive ? ansi.bold(ansi.cyan(choice.label)) : choice.label;
                const badge = choice.badge ? ` ${choice.badge}` : '';
                lines.push(`  ${pointer} ${box} ${label}${badge}`);

                if (choice.hint) {
                    lines.push(`      ${ansi.dim(choice.hint)}`);
                }
            });

            if (warningMsg) {
                lines.push(`  ${ansi.yellow(`⚠ ${warningMsg}`)}`);
            }

            process.stdout.write(`${lines.join('\n')}\n`);
            renderedLines = lines.length;
        };

        readline.emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdout.write(ansi.hideCursor);

        const cleanup = (): void => {
            process.stdin.removeListener('keypress', onKeypress);
            try {
                process.stdin.setRawMode(false);
            } catch {
                // Ignore
            }
            process.stdin.pause();
            process.stdout.write(ansi.showCursor);
        };

        const onKeypress = (_str: string, key: readline.Key): void => {
            if (!key) {
                return;
            }

            if ((key.ctrl && key.name === 'c') || key.name === 'escape') {
                clearLines(renderedLines);
                cleanup();
                reject(new PromptCancelledError());
                return;
            }

            if (key.name === 'up' || key.name === 'k') {
                cursor = (cursor - 1 + options.choices.length) % options.choices.length;
                warningMsg = '';
                render(false);
                return;
            }

            if (key.name === 'down' || key.name === 'j') {
                cursor = (cursor + 1) % options.choices.length;
                warningMsg = '';
                render(false);
                return;
            }

            if (key.name === 'space') {
                if (selectedSet.has(cursor)) {
                    selectedSet.delete(cursor);
                } else {
                    selectedSet.add(cursor);
                }
                warningMsg = '';
                render(false);
                return;
            }

            if (key.name === 'a') {
                if (selectedSet.size === options.choices.length) {
                    selectedSet.clear();
                } else {
                    options.choices.forEach((_c, idx) => selectedSet.add(idx));
                }
                warningMsg = '';
                render(false);
                return;
            }

            if (key.name === 'return' || key.name === 'enter') {
                if (selectedSet.size < minSelected) {
                    warningMsg = `Please select at least ${minSelected} item(s) with Space.`;
                    render(false);
                    return;
                }

                render(true);
                cleanup();
                const values = [...selectedSet]
                    .sort((a, b) => a - b)
                    .map((idx) => options.choices[idx]!.value);
                resolve(values);
            }
        };

        process.stdin.on('keypress', onKeypress);
        render(false);
    });
}

export async function confirmPrompt(options: {
    message: string;
    defaultValue?: boolean;
}): Promise<boolean> {
    const def = options.defaultValue ?? true;

    if (!canUseRawMode()) {
        const suffix = def ? ansi.dim('(Y/n)') : ansi.dim('(y/N)');
        const raw = (await askLine(`${ansi.emerald('?')} ${ansi.bold(options.message)} ${suffix} `))
            .trim()
            .toLowerCase();

        if (raw === '') {
            return def;
        }

        return raw === 'y' || raw === 'yes';
    }

    return await new Promise<boolean>((resolve, reject) => {
        let value = def;
        let renderedLines = 0;

        const render = (finalized = false): void => {
            clearLines(renderedLines);

            if (finalized) {
                const label = value ? ansi.emerald('Yes') : ansi.dim('No');
                process.stdout.write(`${ansi.emerald('✔')} ${ansi.bold(options.message)} ${label}\n`);
                renderedLines = 0;
                return;
            }

            const yesBtn = value ? ansi.bgEmerald(' Yes ') : ansi.dim(' Yes ');
            const noBtn = !value ? ansi.bgEmerald(' No ') : ansi.dim(' No ');
            const line = `${ansi.emerald('?')} ${ansi.bold(options.message)}  ${yesBtn} ${ansi.dim('/')} ${noBtn}  ${ansi.dim('(←/→ toggle, Enter confirm)')}`;
            process.stdout.write(`${line}\n`);
            renderedLines = 1;
        };

        readline.emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdout.write(ansi.hideCursor);

        const cleanup = (): void => {
            process.stdin.removeListener('keypress', onKeypress);
            try {
                process.stdin.setRawMode(false);
            } catch {
                // Ignore if already restored
            }
            process.stdin.pause();
            process.stdout.write(ansi.showCursor);
        };

        const onKeypress = (_str: string, key: readline.Key): void => {
            if (!key) {
                return;
            }

            if ((key.ctrl && key.name === 'c') || key.name === 'escape') {
                clearLines(renderedLines);
                cleanup();
                reject(new PromptCancelledError());
                return;
            }

            if (
                key.name === 'left' ||
                key.name === 'right' ||
                key.name === 'tab' ||
                key.name === 'space'
            ) {
                value = !value;
                render(false);
                return;
            }

            if (key.name === 'y') {
                value = true;
                render(true);
                cleanup();
                resolve(true);
                return;
            }

            if (key.name === 'n') {
                value = false;
                render(true);
                cleanup();
                resolve(false);
                return;
            }

            if (key.name === 'return' || key.name === 'enter') {
                render(true);
                cleanup();
                resolve(value);
            }
        };

        process.stdin.on('keypress', onKeypress);
        render(false);
    });
}

export async function textPrompt(options: {
    message: string;
    defaultValue?: string;
    validate?: (value: string) => string | null;
}): Promise<string> {
    const defaultHint = options.defaultValue ? ansi.dim(` (${options.defaultValue})`) : '';

    while (true) {
        const raw = (
            await askLine(`${ansi.emerald('?')} ${ansi.bold(options.message)}${defaultHint}: `)
        ).trim();

        const finalValue = raw === '' ? (options.defaultValue ?? '') : raw;
        const error = options.validate ? options.validate(finalValue) : null;

        if (!error) {
            return finalValue;
        }

        console.log(`  ${ansi.yellow(`⚠ ${error}`)}`);
    }
}
