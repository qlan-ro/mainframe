import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MarkdownBody } from '@/features/chat/parts/markdown-text';
import { DiffBody } from '@/features/chat/tools/bodies/DiffBody';
import { installTouchTranscript } from './touch-transcript';

afterEach(() => {
  delete document.documentElement.dataset.transcriptDensity;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('reveals only the active gate field after the keyboard resizes the viewport', () => {
  const viewport = new EventTarget();
  vi.stubGlobal('visualViewport', viewport);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  document.body.innerHTML = '<div data-chat-gate><input data-slot="questionnaire-input"></div><textarea></textarea>';
  const field = document.querySelector('input')!;
  field.scrollIntoView = vi.fn();

  installTouchTranscript();
  field.focus();
  viewport.dispatchEvent(new Event('resize'));
  frames.shift()!(0);
  expect(field.scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });

  viewport.dispatchEvent(new Event('resize'));
  document.querySelector('textarea')!.focus();
  frames.shift()!(0);
  expect(field.scrollIntoView).toHaveBeenCalledTimes(1);
  viewport.dispatchEvent(new Event('resize'));
  expect(frames).toHaveLength(0);
});

it.each([false, true])('wraps code by default only on touch (%s)', (touch) => {
  if (touch) installTouchTranscript();
  const url = 'https://example.test/' + 'a'.repeat(160);
  const { container } = render(
    <TooltipProvider>
      <MarkdownBody
        text={[
          '```text\nA long line\nb\nc\nd\n```',
          `[${url}](${url})`,
          '| A | B |\n| --- | --- |\n| 1 | 2 |',
          '![Garden](https://example.test/garden.png)',
        ].join('\n\n')}
      />
      <DiffBody
        id="fixture"
        testId="fixture"
        hunks={[{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-old', '+new'] }]}
      />
    </TooltipProvider>,
  );
  for (const [index, toggle] of ['chat-code-wrap', 'fixture-wrap'].entries()) {
    const block = container.querySelectorAll('[data-slot="code-block-content"]')[index]!;
    expect(block.hasAttribute('data-wrap'), toggle).toBe(touch);
    fireEvent.click(screen.getByTestId(toggle));
    expect(block.hasAttribute('data-wrap'), toggle).toBe(!touch);
  }
  const table = screen.getByRole('region', { name: 'Table' });
  expect(table).toHaveAttribute('data-slot', 'markdown-table-scroll');
  expect(table).toHaveAttribute('tabindex', '0');
  expect(screen.getByRole('link', { name: url })).toHaveAttribute('href', url);
  expect(container.querySelector('[data-image-frame]')).toContainElement(screen.getByAltText('Garden'));
});

const markdown = (text: string) =>
  render(
    <TooltipProvider>
      <MarkdownBody text={text} />
    </TooltipProvider>,
  );
const SENTENCES =
  '| Way | What happens |\n| --- | --- |\n| Keep a key | The bank sees the second try as the same payment |';
const COUNTED =
  '| Part | What happens |\n| --- | --- |\n| Bank | 2 retries, then the request fails for good |\n| Shop | 3 services need a new deploy |';
const NUMBERS =
  '| Page | Change | Note |\n| --- | --- | --- |\n| Start | −52% | 310 KB |\n| Checkout | −44% | 420 KB |';

it.each([
  { name: 'sentences on a phone', touch: true, text: SENTENCES, blocks: true },
  { name: 'sentences that start with a number', touch: true, text: COUNTED, blocks: true },
  { name: 'numbers on a phone', touch: true, text: NUMBERS, blocks: false },
  { name: 'sentences on a computer', touch: false, text: SENTENCES, blocks: false },
])('shows a table of $name as blocks: $blocks', ({ touch, text, blocks }) => {
  if (touch) installTouchTranscript();
  markdown(text);
  expect(screen.queryByRole('region', { name: 'Table' }) === null).toBe(blocks);
  expect(screen.getByRole('table')).toBeInTheDocument();
  if (blocks) expect(screen.getAllByRole('cell')[0]).toHaveAttribute('data-label', 'What happens');
});

it.each([
  { name: 'a folder tree', code: 'src/\n├─ a.ts\n└─ b.ts\n', language: '', drawn: true },
  { name: 'boxes typed with a keyboard', code: '+-----+\n| Bank |\n+-----+\n', language: 'text', drawn: true },
  {
    name: 'a program that prints a line',
    code: "print('──')\nx = 1\ny = 2\nz = 3\n",
    language: 'python',
    drawn: false,
  },
  { name: 'plain output', code: 'a - b\nc + d\ne\nf\n', language: '', drawn: false },
])('keeps $name unbroken on a phone, with Copy after a tap: $drawn', ({ code, language, drawn }) => {
  installTouchTranscript();
  const { container } = markdown('```' + language + '\n' + code + '```');
  const block = container.querySelector('[data-slot="code-block-content"]')!;
  expect(block.hasAttribute('data-wrap')).toBe(!drawn);
  expect(screen.queryByTestId('chat-code-wrap') === null).toBe(drawn);
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
});
