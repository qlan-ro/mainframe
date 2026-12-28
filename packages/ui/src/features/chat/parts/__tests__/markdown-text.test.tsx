/** Markdown through `MarkdownBody` (Streamdown and the transcript's component map), settled and while it streams. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import * as highlighter from '@/lib/highlighter';
import { MarkdownBody } from '../markdown-text';
import { urlTransform } from '../markdown-url-transform';
import { hasFootnoteSyntax } from '../split-blocks';

/** Counts renders of the list component, the first block of the growing replies. */
const listRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('../markdown-lists', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../markdown-lists')>();
  function CountedUl(props: React.ComponentProps<'ul'>) {
    listRenders.count += 1;
    return <actual.MarkdownUl {...props} />;
  }
  return { ...actual, MarkdownUl: CountedUl };
});

const texts = (container: Element, selector: string) =>
  [...container.querySelectorAll(selector)].map((element) => element.textContent);
const CODE_LINE = '[data-slot="code-block-line"]';

describe('while the reply streams', () => {
  beforeEach(() => void (listRenders.count = 0));

  it.each([
    ['an open fence is a code block', 'Intro\n\n```ts\nconst a\nconst b', CODE_LINE, ['const a', 'const b'], /^[^`]*$/],
    ['half a table is a table', '| A | B |\n| --- | --- |\n| c | 1', 'th, td', ['A', 'B', 'c', '1'], /^ABc1$/],
    ['a header without its delimiter row is text', '| A | B |\n| --- |', 'table', [], /^\| A \| B \|/],
    ['bold cut mid-word is bold', 'This is **impor', 'strong', ['impor'], /^This is impor$/],
    ['a link cut mid-URL is its text', 'See [the docs](https://exa', 'a[href]', [], /^See the docs$/],
  ])('%s', (_case, text, selector, parts, whole) => {
    const { container } = render(<MarkdownBody running text={text} />);
    expect(texts(container, selector)).toEqual(parts);
    expect(container.textContent).toMatch(whole);
  });

  it('a reply that settles with the same text is shown as written again', () => {
    const text = 'Call my_func and then _private';
    const { container, rerender } = render(<MarkdownBody running text={text} />);
    expect(texts(container, 'em')).toEqual(['private']);
    rerender(<MarkdownBody text={text} />);
    expect(texts(container, 'em')).toEqual([]);
    expect(container.textContent).toBe(text);
  });

  it.each([
    ['prose', 'The paragraph'],
    ['prose that cites a footnote with no definition yet', 'Cited here.[^1] And more'],
    ['prose after a fence that only looks like a definition', 'Cited[^1].\n\n```md\n[^1]: no\n```\n\nThe end'],
  ])('a finished list is not rendered again as %s grows', (_case, tail) => {
    const text = `- one\n- two\n\n${tail}`;
    const { container, rerender } = render(<MarkdownBody running text={text} />);
    const list = container.querySelector('ul');
    const renders = listRenders.count;
    expect(renders).toBeGreaterThan(0);

    for (const more of [' keeps', ' keeps growing.']) rerender(<MarkdownBody running text={text + more} />);
    expect(texts(container, 'p').pop()).toBe(`${tail.split('\n').pop()} keeps growing.`);
    expect(listRenders.count).toBe(renders);
    expect(container.querySelector('ul')).toBe(list);
  });

  it('a footnote shows its note once its definition arrives, even straight after a fence', async () => {
    const text = 'Claim[^1].\n\n```js\na\nb\n```\n';
    const { container, rerender } = render(<MarkdownBody running text={text} />);
    await act(async () => rerender(<MarkdownBody running text={`${text}[^1]: The note.`} />));
    expect(container.querySelector('[data-footnotes]')).toHaveTextContent('The note.');
    expect(texts(container, 'sup a')).toEqual(['1']);
  });

  it.each([
    [true, 'A claim[^1] in prose.'],
    [true, '```\n[^a]\n```\n\nSee[^1].'],
    [false, 'Use the class `[^a-z]` here.'],
    [false, '```sh\ngrep "[^a-z]" file\n```'],
    [false, '```js\na\nb [^1]\nc\n```'],
    [false, '~~~\na\n[^x]\n~~~'],
    [false, '```js\na\nb [^1]'],
  ])('reads footnote syntax (%s) outside code only: %j', (found, text) => {
    expect(hasFootnoteSyntax(text)).toBe(found);
  });
});

it('a task says whether it is done without being a control, and its words wrap as text', () => {
  const { container } = render(<MarkdownBody text={'- [x] run `rg` first\n- [ ] then stop'} />);
  const [done, open] = container.querySelectorAll('li');
  expect(done).toHaveTextContent(/^Done: run rg first$/);
  expect(open).toHaveTextContent(/^Not done: then stop$/);
  expect([...container.querySelectorAll('[data-checked]')].map((box) => box.getAttribute('data-checked'))).toEqual([
    'true',
    'false',
  ]);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(done!.className).not.toContain('flex');
});

describe('a code block', () => {
  const { PLAIN_CODE_MAX_CHARS, PLAIN_CODE_MAX_LINES } = highlighter;
  const rows = (count: number) => Array.from({ length: count }, (_, i) => `row ${i}`);

  it.each([
    ['', ['one', '', 'three'], 'text', ['one', '\n', 'three']],
    ['ts', rows(PLAIN_CODE_MAX_LINES), 'ts', rows(PLAIN_CODE_MAX_LINES)],
    ['ts', rows(PLAIN_CODE_MAX_LINES + 1), 'ts', null],
    ['ts', ['x'.repeat(PLAIN_CODE_MAX_CHARS + 1)], 'ts', null],
  ])('in "%s" numbers its lines up to the size limits, then is plain text', async (language, code, title, lines) => {
    const load = vi.spyOn(highlighter, 'loadHighlighter');
    const { container } = render(<MarkdownBody text={`\`\`\`${language}\n${code.join('\n')}\n\`\`\``} />);
    const content = container.querySelector('[data-slot="code-block-content"]')!;
    const short = code.length <= 3;
    expect(texts(container, '[data-slot="code-block-title"]')).toEqual(short ? [] : [title]);
    if (short) expect(content).toHaveAttribute('data-wrap', 'true');
    expect(container.querySelector('[data-testid="chat-code-copy"]')).not.toBeNull();
    expect(texts(content, CODE_LINE)).toEqual(lines ?? []);
    expect(content.getAttribute('data-numbered')).toBe(lines && !short ? 'true' : null);
    expect(content.hasAttribute('data-plain')).toBe(!lines);
    if (!lines) expect(content.textContent).toBe(code.join('\n'));
    // A large block asks for no language, which loads no tokenizer.
    expect(new Set(load.mock.calls.map(([asked]) => asked))).toEqual(new Set([lines ? language : '']));
    await act(async () => {});
    load.mockRestore();
  });

  it('copies its code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<MarkdownBody text={'```bash\necho hi\n```'} />);
    const button = screen.getByRole('button', { name: 'Copy' });
    await act(async () => void fireEvent.click(button));
    expect(writeText).toHaveBeenCalledWith('echo hi');
    expect(button).toHaveAccessibleName('Copied');
  });
});

it.each([
  ['href', 'https://example.com', true],
  ['href', 'file:///a/b.ts', true],
  ['href', 'slack://channel/123', true],
  ['href', 'javascript:alert(1)', false],
  ['src', 'file:///a/b.png', true],
  ['src', '/abs/x.png', true],
  ['src', 'C:/x.png', true],
  ['src', 'a/x.png', true],
  ['src', '~/x.png', true],
  ['src', 'slack://channel/123', true],
  ['src', 'javascript:alert(1)', false],
])('a %s of %s is kept: %s', (key, url, kept) => {
  expect(urlTransform(url, key)).toBe(kept ? url : '');
});
