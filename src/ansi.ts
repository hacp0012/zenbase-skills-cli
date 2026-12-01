const supportsColor =
    Boolean(process.stdout.isTTY) &&
    process.env.NO_COLOR === undefined &&
    process.env.TERM !== 'dumb';

function wrap(code: string, text: string): string {
    if (!supportsColor) {
        return text;
    }

    return `\x1b[${code}m${text}\x1b[0m`;
}

export const ansi = {
    supportsColor,
    bold: (text: string): string => wrap('1', text),
    dim: (text: string): string => wrap('2', text),
    italic: (text: string): string => wrap('3', text),
    emerald: (text: string): string => wrap('38;5;42', text),
    green: (text: string): string => wrap('32', text),
    yellow: (text: string): string => wrap('33', text),
    red: (text: string): string => wrap('31', text),
    cyan: (text: string): string => wrap('36', text),
    magenta: (text: string): string => wrap('35', text),
    gray: (text: string): string => wrap('90', text),
    bgEmerald: (text: string): string => wrap('48;5;29;97', text),
    hideCursor: '\x1b[?25l',
    showCursor: '\x1b[?25h',
};

export function printBanner(version: string): void {
    const title = ansi.bold(ansi.emerald('Zenbase Skills CLI'));
    const ver = ansi.dim(`v${version}`);
    const line = ansi.dim('────────────────────────────────────────────────────────');

    console.log('');
    console.log(`  ${ansi.bgEmerald(' ZB ')}  ${title} ${ver}`);
    console.log(`  ${ansi.dim('Installateur interactif & automatisé des Agent Skills Zenbase')}`);
    console.log(`  ${line}`);
    console.log('');
}
