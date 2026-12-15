/**
 * shadcn Code Block's highlighter (`lib/highlighter.tsx` from the registry), with
 * four changes:
 * - One theme, whose colours are Mainframe's code tokens (`--mf-code-*`) as CSS
 *   variables, mapped by scope as the markdown code blocks always were (#465). The
 *   variables switch with light and dark, so nothing is tokenized again when the
 *   mode changes. It replaces the registry's github-light and github-dark pair.
 * - Mainframe's languages and the aliases a file's extension gives.
 * - A `terminal` language: a command's output, its escape sequences already
 *   stripped, coloured line by line by what each line says (`terminal-lines.tsx`).
 *   Like `ansi`, it has no grammar state, so it streams the same way.
 * - Oniguruma's WASM engine, not the JavaScript one, unless WASM cannot load.
 */
import type * as React from 'react';
import type { GrammarState, HighlighterCore, ThemeRegistration } from 'shiki/core';
import { terminalLine } from './terminal-lines';

// Each language loads the first time it is used.
const languages = {
  bash: () => import('shiki/langs/shellscript.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
};

const aliases: Record<string, keyof typeof languages> = {
  cjs: 'javascript',
  cts: 'typescript',
  htm: 'html',
  js: 'javascript',
  md: 'markdown',
  mjs: 'javascript',
  mts: 'typescript',
  py: 'python',
  rs: 'rust',
  sh: 'bash',
  shell: 'bash',
  shellscript: 'bash',
  svg: 'xml',
  ts: 'typescript',
  yml: 'yaml',
  zsh: 'bash',
};

const THEME = 'mainframe';

const theme: ThemeRegistration = {
  name: THEME,
  type: 'light',
  fg: 'var(--mf-code-fg)',
  bg: 'var(--mf-code-bg)',
  settings: [
    { scope: ['keyword', 'storage', 'modifier'], settings: { foreground: 'var(--mf-code-kw)' } },
    { scope: ['string', 'string.quoted', 'string.template'], settings: { foreground: 'var(--mf-code-str)' } },
    { scope: ['entity.name.function', 'support.function'], settings: { foreground: 'var(--mf-code-fn)' } },
    {
      scope: ['entity.name.type', 'support.type', 'entity.name.class'],
      settings: { foreground: 'var(--mf-code-type)' },
    },
    { scope: ['constant.numeric', 'constant.language'], settings: { foreground: 'var(--mf-code-num)' } },
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: 'var(--mf-code-cmt)', fontStyle: 'italic' },
    },
  ],
};

let highlighter: Promise<HighlighterCore> | undefined;

// WebKit compiles the JavaScript engine's regexes ~9x slower: ~750 ms on the main thread for a first TS block.
async function createEngine() {
  try {
    const { createOnigurumaEngine } = await import('shiki/engine/oniguruma');
    return await createOnigurumaEngine(import('shiki/wasm'));
  } catch (error) {
    console.warn('[highlighter] Oniguruma engine unavailable; using the JavaScript engine', error);
    const { createJavaScriptRegexEngine } = await import('shiki/engine/javascript');
    return createJavaScriptRegexEngine({ forgiving: true });
  }
}

function getHighlighter() {
  highlighter ??= Promise.all([import('shiki/core'), createEngine()]).then(([{ createHighlighterCore }, engine]) =>
    createHighlighterCore({ themes: [theme], langs: [], engine }),
  );

  return highlighter;
}

type Language = keyof typeof languages | 'ansi' | 'terminal';

function getLanguage(language: string): Language | null {
  const name = language.toLowerCase();

  if (name === 'ansi' || name === 'terminal') {
    return name;
  }

  if (name in languages) {
    return name as keyof typeof languages;
  }

  return aliases[name] ?? null;
}

/** A file's language, from its extension; '' when it has none the highlighter knows. */
export function languageOfPath(path: string | undefined): string {
  const extension = path && /\.([^./\\]+)$/.exec(path)?.[1];
  return extension && getLanguage(extension) ? extension.toLowerCase() : '';
}

/**
 * Past either limit code is plain text: one text node, no per-line elements and no
 * tokenizing. Typical pasted code and logs sit well below them (500 lines is a few
 * dozen KB at most; a highlighted block that size is a few thousand elements and a
 * few tens of ms of Shiki), while a 20k-line log would be 20k rows and a synchronous
 * tokenization on the main thread. The size limit catches a minified one-liner the
 * line limit misses.
 */
export const PLAIN_CODE_MAX_LINES = 500;
export const PLAIN_CODE_MAX_CHARS = 50_000;

export function isLargeCode(code: string): boolean {
  if (code.length > PLAIN_CODE_MAX_CHARS) return true;
  let lines = 1;
  for (let i = code.indexOf('\n'); i !== -1; i = code.indexOf('\n', i + 1)) {
    if (++lines > PLAIN_CODE_MAX_LINES) return true;
  }
  return false;
}

const terminal = {
  highlight(code: string, _state?: GrammarState) {
    return {
      lines: code.split('\n').map((line) => terminalLine(line)) as React.ReactNode[],
      state: undefined as GrammarState | undefined,
    };
  },
};

// Loads a language and returns a highlighter for it, or null for a language
// that is not listed.
export async function loadHighlighter(language: string) {
  const lang = getLanguage(language);

  if (!lang) {
    return null;
  }

  if (lang === 'terminal') {
    return terminal;
  }

  const shiki = await getHighlighter();

  if (lang !== 'ansi' && !shiki.getLoadedLanguages().includes(lang)) {
    await shiki.loadLanguage(languages[lang]);
  }

  return {
    // Returns one React node per line, and the grammar state after the last
    // line. Pass that state back to continue where the code left off.
    highlight(code: string, state?: GrammarState) {
      const tokenize = (text: string) =>
        shiki.codeToTokens(text, {
          lang,
          theme: THEME,
          grammarState: state,
        }).tokens;

      // ANSI has no grammar state, so each line is tokenized on its own and
      // gets the same colors whether it arrives in one piece or streams.
      const tokens = lang === 'ansi' ? code.split('\n').flatMap((line) => tokenize(line)) : tokenize(code);

      return {
        lines: tokens.map((line) =>
          line.map((token, index) => (
            <span
              key={index}
              style={{ color: token.color, fontStyle: (token.fontStyle ?? 0) & 1 ? 'italic' : undefined }}
            >
              {token.content}
            </span>
          )),
        ) as React.ReactNode[],
        state: lang === 'ansi' ? undefined : shiki.getLastGrammarState(tokens),
      };
    },
  };
}

export type LoadedHighlighter = NonNullable<Awaited<ReturnType<typeof loadHighlighter>>>;
