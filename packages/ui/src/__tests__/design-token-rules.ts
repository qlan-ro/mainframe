/** What the design token audit counts as off-token, in TS/TSX source and in stylesheets. */

const CSS_NAMED_COLORS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
  cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray
  darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
  darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue
  firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
  hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue
  mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred
  midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple
  rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
  slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
  yellowgreen`.split(/\s+/),
);

/** `oklch(from var(--x) …)` derives from a token, so only a literal ground counts. */
const RAW_COLOR = new RegExp(
  [
    String.raw`(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b`,
    String.raw`\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\((?![\s_]*from[\s_]+var\()[^)]*\)`,
    String.raw`\bcolor\([\s_]*(?:srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz)[^)]*\)`,
  ].join('|'),
  'gi',
);

const UTILITY_PREFIX = String.raw`(?<![\w-])(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|inset-ring|outline|divide|fill|stroke|shadow|inset-shadow|drop-shadow|text-shadow|from|via|to|placeholder|caret|accent|decoration)`;
const STOCK_HUES =
  'slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const STOCK_PALETTE = new RegExp(`${UTILITY_PREFIX}-(?:black|white|(?:${STOCK_HUES})-\\d+)\\b`, 'g');

const STYLE_COLOR_PROP = String.raw`(?<![\w-])(?:color|background(?:Color)?|border(?:Top|Right|Bottom|Left|Inline|Block)?Color|outlineColor|textDecorationColor|caretColor|accentColor|fill|stroke|stopColor|floodColor)`;
const NAMED_IN_TS = new RegExp(
  [
    String.raw`${STYLE_COLOR_PROP}\s*(?::|=(?!=))\s*\{?\s*(['"\x60])([a-zA-Z]+)\1`,
    String.raw`(?<![\w-])[a-z][\w-]*-\[(?:color:)?([a-zA-Z]+)\]`,
    String.raw`\[[a-z-]*(?:color|background|fill|stroke):([a-zA-Z]+)\]`,
  ].join('|'),
  'g',
);

const OFF_SCALE_TYPE = new RegExp(
  [
    String.raw`(?<![\w-])(?:text|tracking|leading|font)-\[[^\]]+\]`,
    String.raw`(?<![\w-])tracking-(?!tight\b|normal\b|wide\b)[a-z-]+`,
    String.raw`(?<![\w-])text-(?:xl|[2-9]xl)\b`,
    String.raw`\b(?:fontSize|lineHeight|letterSpacing)\s*:\s*(?:(['"])(?!var\()[^'"]*\1|\d[\d.]*)`,
  ].join('|'),
  'g',
);

export const MF_UTILITY = new RegExp(`${UTILITY_PREFIX}-mf-[\\w-]*`, 'g');

const matches = (text: string, pattern: RegExp): string[] => text.match(pattern) ?? [];
const isNamed = (word: string | undefined): boolean => !!word && CSS_NAMED_COLORS.has(word.toLowerCase());

export interface Declaration {
  property: string;
  value: string;
}

/** Declarations of a stylesheet, nested rules included; `@apply` comes back as a property. */
export function declarations(css: string): Declaration[] {
  return [...css.matchAll(/([^{};]+)(?=[;}])/g)].flatMap(([segment]) => {
    const apply = segment.match(/^\s*@apply\s+([\s\S]+)$/);
    if (apply) return [{ property: '@apply', value: apply[1]!.trim() }];
    const split = segment.match(/^\s*(-?-?[a-z][\w-]*)\s*:([\s\S]*)$/i);
    return split ? [{ property: split[1]!.toLowerCase(), value: split[2]!.trim() }] : [];
  });
}

const THEME_FILES = new Set([
  'styles/globals.css',
  'styles/domain-tokens.css',
  'styles/picker-tokens.css',
  'styles/theme-utilities.css',
  'styles/graphite.css',
]);
/** A mask only reads alpha, and only a theme file may give a custom property a colour of its own. */
const paints = ({ property }: Declaration, rel: string): boolean =>
  property.startsWith('--') ? !THEME_FILES.has(rel) : !/^(?:-webkit-)?mask\b/.test(property);
const CARRIES_COLOR = /^--|color|shadow|^(?:background|border|outline|fill|stroke|text-decoration|column-rule)\b/;
const CSS_TYPE = /^(?:font-size|line-height|letter-spacing)$/;

export interface Rule {
  ts: (text: string) => string[];
  css: (declarations: Declaration[], rel: string) => string[];
}

export const RULES: Record<string, Rule> = {
  'raw colour literals': {
    ts: (text) => matches(text, RAW_COLOR),
    css: (decls, rel) => decls.filter((decl) => paints(decl, rel)).flatMap(({ value }) => matches(value, RAW_COLOR)),
  },
  'CSS named colours in styles': {
    ts: (text) =>
      [...text.matchAll(NAMED_IN_TS)].filter(([, , a, b, c]) => isNamed(a ?? b ?? c)).map(([match]) => match),
    css: (decls, rel) =>
      decls
        .filter((decl) => paints(decl, rel) && CARRIES_COLOR.test(decl.property))
        .flatMap(({ property, value }) =>
          matches(value.replace(/var\([^)]*\)|(['"]).*?\1/g, ''), /\b[a-z]+\b/gi)
            .filter(isNamed)
            .map((name) => `${property}: ${name}`),
        ),
  },
  'stock Tailwind palette utilities': {
    ts: (text) => matches(text, STOCK_PALETTE),
    css: (decls) => decls.filter((d) => d.property === '@apply').flatMap(({ value }) => matches(value, STOCK_PALETTE)),
  },
  'arbitrary or off-scale typography': {
    ts: (text) => matches(text, OFF_SCALE_TYPE),
    css: (decls) =>
      decls.flatMap(({ property, value }) => {
        if (property === '@apply') return matches(value, OFF_SCALE_TYPE);
        const literal = CSS_TYPE.test(property) && /\d/.test(value.replace(/var\([^)]*\)/g, ''));
        return literal ? [`${property}: ${value}`] : [];
      }),
  },
};

/** Names the app's `@theme` blocks map, and the utility classes its stylesheets define by hand. */
export function themeNames(stylesheets: { text: string }[]): { tokens: Set<string>; classes: Set<string> } {
  const tokens = new Set<string>();
  const classes = new Set<string>();
  for (const { text } of stylesheets) {
    for (const [, body] of text.matchAll(/@theme[^{]*\{([^}]*)\}/g)) {
      for (const [, name] of body!.matchAll(/(--[\w-]+)\s*:/g)) tokens.add(name!);
    }
    for (const [, name] of text.matchAll(/\.([a-z][\w-]*-mf-[\w-]+)/g)) classes.add(name!);
  }
  return { tokens, classes };
}

/** `var(--mf-x)` or Tailwind's `-(--mf-x)` with no fallback: it paints nothing unless something defines it. */
export const MF_VARIABLE = /(?:var\(|-\()(--mf-[\w-]+)\s*\)/g;

/** Custom properties a stylesheet declares, or a script names whole (a `style` key, a `setProperty` name). */
export function definedProperties(stylesheets: { text: string }[], sources: { text: string }[]): Set<string> {
  return new Set([
    ...stylesheets.flatMap(({ text }) => [...text.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name!)),
    ...sources.flatMap(({ text }) => [...text.matchAll(/(['"`])(--[\w-]+)\1/g)].map(([, , name]) => name!)),
  ]);
}

/** An `mf-*` utility Tailwind generates: a mapped colour (or its own namespace), or a hand-written class. */
export function isMappedUtility(utility: string, theme: ReturnType<typeof themeNames>): boolean {
  const [, prefix, name] = utility.match(/^(.*?)-mf-(.*)$/) ?? [];
  if (!name || name.endsWith('-')) return false;
  const namespace = prefix === 'shadow' || prefix === 'text' ? prefix : 'color';
  return (
    theme.classes.has(utility) ||
    theme.tokens.has(`--color-mf-${name}`) ||
    theme.tokens.has(`--${namespace}-mf-${name}`)
  );
}
