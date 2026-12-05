import { describe, it, expect } from 'vitest';
import { stringToTokens, tokensToAST } from 'react-native-markdown-display';

import { markdownParser } from '../markdown-parser';
import { inlineAstToRuns, type MarkdownAstNode } from '../markdown-inline';

function runsFor(src: string) {
  const ast = tokensToAST(stringToTokens(src, markdownParser)) as MarkdownAstNode[];
  const para = ast.find((n) => n.type === 'paragraph');
  if (!para) throw new Error('no paragraph node');
  return inlineAstToRuns(para);
}

describe('markdownParser + inlineAstToRuns integration', () => {
  it('turns a bare URL typed in prose into a link run', () => {
    expect(runsFor('See https://example.com now')).toEqual([
      { text: 'See ' },
      { text: 'https://example.com', link: 'https://example.com' },
      { text: ' now' },
    ]);
  });

  it('does not linkify a bare URL inside inline code', () => {
    const runs = runsFor('Run `curl https://example.com` please');

    const codeRun = runs.find((r) => r.text === 'curl https://example.com');
    expect(codeRun).toEqual({ text: 'curl https://example.com', code: true });
    expect(runs.some((r) => 'link' in r)).toBe(false);
  });

  it('still resolves an authored markdown link alongside linkify', () => {
    expect(runsFor('[docs](https://example.com/docs)')).toEqual([{ text: 'docs', link: 'https://example.com/docs' }]);
  });

  it('does not linkify a schemeless file path that looks like a domain', () => {
    // `state.rs` reads as a `.rs` (Serbia) domain to fuzzy linkify; requiring a scheme
    // leaves it as plain text.
    const runs = runsFor('read the current state.rs file');
    expect(runs.some((r) => 'link' in r)).toBe(false);
    expect(runs).toEqual([{ text: 'read the current state.rs file' }]);
  });

  it('does not fuzzy-linkify a bare domain without a scheme', () => {
    const runs = runsFor('go to example.com today');
    expect(runs.some((r) => 'link' in r)).toBe(false);
  });

  it('does not fuzzy-linkify a bare email address', () => {
    const runs = runsFor('ping me at dev@example.com please');
    expect(runs.some((r) => 'link' in r)).toBe(false);
  });
});
