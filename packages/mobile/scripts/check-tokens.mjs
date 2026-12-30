import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTheme } from './generate-theme.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const exceptions = new Set([
  // Expo builds the start screen from it, before any theme is loaded.
  'app.json',
  'desktop-palette.generated.css',
  'theme/desktop-palette.generated.ts',
  'scripts/generate-theme.cjs',
  'scripts/check-tokens.mjs',
]);

const literal = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|hwb|lab|lch)\(/i;
const propertyColor = /\b(?:\w*[Cc]olor|fill|stroke|background)\s*[:=]\s*['"]([a-z]+)['"]/gi;
const utilityPrefix =
  'bg|text|border|ring(?:-offset)?|fill|stroke|shadow|from|via|to|placeholder|divide|outline|caret|decoration';
const utilityPalette =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const utility = new RegExp(`\\b(?:${utilityPrefix})-(?:black|white|(?:${utilityPalette})-\\d+)\\b`);
const cssNames = new Set(
  `
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
  burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid
  darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
  deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro
  ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
  lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue
  mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred
  midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple
  rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver
  skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet
  wheat white whitesmoke yellow yellowgreen
`
    .trim()
    .split(/\s+/),
);
const toneFiles = new Set([
  'components/chat/ChatQuotaPill.tsx',
  'components/chat/composer/config-data.ts',
  'components/chat/tools/shared.tsx',
  'components/sandbox/SandboxHeader.tsx',
  'components/settings/UsageGroup.tsx',
  'gallery/fixtures.ts',
  'lib/quota-format.ts',
]);
const nativeExports =
  /^(export const (?:MV_SHADOWS|MV_ADAPTERS|MV_SERVER_TINTS|HEX_BLACK|BRAND|MV_TOGGLE_TRACK)\b[^;]+;)/gm;

export function hasRawColour(line, file) {
  const hasNamedProperty = [...line.matchAll(propertyColor)].some(([, name]) => cssNames.has(name.toLowerCase()));
  const hasNamedLiteral = [...line.matchAll(/(['"`])([a-z]+)\1/gi)].some(([, , name]) => {
    const lower = name.toLowerCase();
    return cssNames.has(lower) && !(toneFiles.has(file) && ['red', 'green'].includes(lower));
  });
  const isHexAlpha = file === 'theme/tokens.ts' && line.trim() === 'return `rgba(${r}, ${g}, ${b}, ${alpha})`;';
  return (!isHexAlpha && literal.test(line)) || utility.test(line) || hasNamedProperty || hasNamedLiteral;
}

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

export function checkTokens() {
  generateTheme(true);
  const failures = [];
  for (const file of sources(root)) {
    const name = relative(root, file);
    if (exceptions.has(name)) continue;
    const source = readFileSync(file, 'utf8');
    const checked =
      name === 'theme/tokens.ts'
        ? source.replace(nativeExports, (declaration) => declaration.replace(/[^\n]/g, ' '))
        : source;
    for (const [index, line] of checked.split('\n').entries()) {
      if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue;
      if (hasRawColour(line, name)) {
        failures.push(
          `${name}:${index + 1} Use a theme token for this colour. Non-colour tone names must be allowlisted.`,
        );
      }
    }
  }
  return failures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const failures = checkTokens();
  for (const failure of failures) console.error(failure);
  process.exitCode = failures.length ? 1 : 0;
}
