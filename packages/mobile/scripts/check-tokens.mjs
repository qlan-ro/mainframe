import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTheme } from './generate-theme.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const exceptions = new Set([
  'desktop-palette.generated.css',
  'theme/desktop-palette.generated.ts',
  'theme/tokens.ts', // Native shadows, platform toggle and brand/server identity.
  'scripts/generate-theme.cjs',
  'scripts/check-tokens.mjs',
  'tailwind.config.ts', // Converts token channels into NativeWind utilities.
]);

const literal = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|hwb|lab|lch)\(/i;
const propertyColor = /\b(?:\w*[Cc]olor|fill|stroke|background)\s*[:=]\s*['"]([a-z]+)['"]/i;
const utility =
  /\b(?:bg|text|border|ring|fill|stroke|shadow|from|via|to)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)\b/;

function* sources(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (
        !entry.name.startsWith('.') &&
        !['node_modules', '__tests__', 'ios', 'android', 'dist', 'build'].includes(entry.name)
      ) {
        yield* sources(path);
      }
    } else if (
      entry.isFile() &&
      /\.(?:[cm]?js|tsx?|css|json)$/.test(entry.name) &&
      !/\.test\.|^vitest\./.test(entry.name)
    ) {
      yield path;
    }
  }
}

generateTheme(true);
let failures = 0;
for (const file of sources(root)) {
  const name = relative(root, file);
  if (exceptions.has(name)) continue;
  const lines = readFileSync(file, 'utf8').split('\n');
  for (const [index, line] of lines.entries()) {
    if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue;
    const named = propertyColor.exec(line)?.[1]?.toLowerCase();
    if (
      literal.test(line) ||
      utility.test(line) ||
      (named && !['transparent', 'currentcolor', 'none', 'auto', 'inherit'].includes(named))
    ) {
      console.error(`${name}:${index + 1} Use a theme token for this colour.`);
      failures++;
    }
  }
}
process.exitCode = failures ? 1 : 0;
