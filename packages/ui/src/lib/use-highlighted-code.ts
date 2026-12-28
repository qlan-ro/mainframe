/**
 * shadcn Code Block's `useHighlightedCode` (`hooks/use-highlighted-code.ts` from the
 * registry), unchanged but for the import path, the highlighter's type, its loading
 * step lifted out as `useHighlighter` so a diff can highlight each side on its own, and
 * keeping a highlighter it already has.
 */
import * as React from 'react';

import { loadHighlighter, type LoadedHighlighter } from '@/lib/highlighter';

/** The highlighter for `language` once it has loaded; null before, or for a language it lacks. */
export function useHighlighter(language: string) {
  const [loaded, setLoaded] = React.useState<{
    language: string;
    highlighter: LoadedHighlighter | null;
  } | null>(null);
  const highlighter = loaded?.language === language ? loaded.highlighter : null;

  React.useEffect(() => {
    let cancelled = false;

    loadHighlighter(language)
      .then((next) => {
        if (!cancelled) {
          // A kept chat runs this again when it comes back. A new highlighter would tokenize every block anew.
          setLoaded((current) => (current?.language === language ? current : { language, highlighter: next }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [language]);

  return highlighter;
}

export function useHighlightedCode(value: string, language: string) {
  // A trailing newline would render as an extra empty line.
  const code = value.endsWith('\n') ? value.slice(0, -1) : value;
  const highlighter = useHighlighter(language);

  // The complete lines, highlighted. While the code streams, only the new
  // lines are tokenized, starting from the grammar state of the last one.
  const [done, setDone] = React.useState<{
    highlighter: typeof highlighter;
    text: string;
    lines: React.ReactNode[];
    state?: Parameters<LoadedHighlighter['highlight']>[1];
  }>({ highlighter: null, text: '', lines: [] });

  let next = done;

  if (next.highlighter !== highlighter || !code.startsWith(next.text)) {
    next = { highlighter, text: '', lines: [] };
  }

  const end = code.lastIndexOf('\n') + 1;

  if (highlighter && end > next.text.length) {
    const result = highlighter.highlight(code.slice(next.text.length, end - 1), next.state);

    next = {
      highlighter,
      text: code.slice(0, end),
      lines: [...next.lines, ...result.lines],
      state: result.state,
    };
  }

  if (next !== done) {
    setDone(next);
  }

  // The last line is still being written, so it is tokenized on every render.
  const tail = code.slice(end);

  return React.useMemo(() => {
    if (!highlighter) {
      return code.split('\n') as React.ReactNode[];
    }

    return [...next.lines, highlighter.highlight(tail, next.state).lines[0]];
  }, [code, highlighter, next, tail]);
}
