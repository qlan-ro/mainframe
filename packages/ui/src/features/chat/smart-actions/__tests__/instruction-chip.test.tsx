/**
 * Which slash instructions of a reply become chips, through the real
 * `MarkdownText` pipeline. A fence has one chip for its header and body: the
 * header draws it, and the body draws nothing.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TextMessagePartProvider } from '@assistant-ui/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { TooltipProvider } from '@/components/ui/tooltip';
import { onSurfaceIntent } from '@/store/surface-intents';

const catalog = vi.hoisted(() => ({ loading: false }));
vi.mock('@/features/skills/use-chat-skills', async (original) => ({
  ...(await original<typeof import('@/features/skills/use-chat-skills')>()),
  useChatSkills: () => ({
    skills: ['todo-pipeline', 'domain-modeling'].map((name) => ({ name, invocationName: name })),
    agents: [],
    loading: catalog.loading,
  }),
}));
vi.mock('../use-instruction-actions', () => ({
  useInstructionActions: () => ({ append: vi.fn(), runInNewSession: vi.fn() }),
}));

import { MarkdownText, markdownComponents } from '../../parts/markdown-text';
import { Prose } from '../../messages/turn/Prose';
import { ReviewCommentCard } from '../../messages/ReviewCommentCard';
import { remarkSmartActions } from '../remark-smart-actions';

const Markdown = MarkdownText as unknown as React.FC;
const reply = (text: string) => (
  <TooltipProvider>
    <TextMessagePartProvider text={text} isRunning={false}>
      <Markdown />
    </TextMessagePartProvider>
  </TooltipProvider>
);
/** Each chip's token and the text it shows. */
const chips = () =>
  [...document.querySelectorAll('[data-smart-action-token]')].map((chip) => [
    chip.getAttribute('data-smart-action-token'),
    chip.textContent,
  ]);

beforeEach(() => void (catalog.loading = false));

const RUN = ['/todo-pipeline', '/todo-pipeline run'];
const TODO = ['/todo-pipeline', '/todo-pipeline'];
const DOMAIN = ['/domain-modeling', '/domain-modeling'];
it.each<[markdown: string, chips: string[][], text?: string]>([
  ['Run /todo-pipeline first', [TODO]],
  ['First /domain-modeling then /todo-pipeline', [DOMAIN, TODO]],
  ['Start with /domain-modeling.', [DOMAIN]],
  ['see **bold** and /domain-modeling', [DOMAIN], 'see bold and /domain-modeling'],
  ['Try `/todo-pipeline run` next', [RUN], 'Try /todo-pipeline run next'],
  ['`/todo-pipeline src/a.ts`', [['/todo-pipeline', '/todo-pipeline src/a.ts']], '/todo-pipeline src/a.ts'],
  ['```\n/todo-pipeline run\n```', [RUN], '/todo-pipeline run'],
  ['```sh\n/todo-pipeline run\n```', [RUN], '/todo-pipeline run'],
  ['Run /unknown-name first', []],
  ['Run /usr/bin/env node', []],
  ['See /README.md for setup', []],
  ['[/todo-pipeline](https://example.com)', [], '/todo-pipeline'],
  ['Try `/domain$modeling` next', [], 'Try /domain$modeling next'],
])('reads %j as the chips %j, with the text around them as written', (markdown, expected, text = markdown) => {
  const { container } = render(reply(markdown));
  expect(chips()).toEqual(expected);
  expect(screen.queryAllByRole('button', { name: 'Add to composer' })).toHaveLength(expected.length);
  expect(container.textContent).toBe(text);
  expect(container.querySelector('pre, [data-smart-action-instruction]')).toBeNull();
  expect(screen.queryByTestId('chat-code-copy')).toBeNull();
});

it('keeps a known instruction next to a complete encoded file path', ({ onTestFinished }) => {
  const intent = vi.fn();
  onTestFinished(onSurfaceIntent(intent));
  const label = '/todo-pipeline%20Project/src/a.ts';
  render(reply('Run /todo-pipeline on ' + label + '.'));
  expect(chips()).toEqual([TODO]);
  fireEvent.click(screen.getByRole('link', { name: label }));
  expect(intent).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'open-file', path: '/todo-pipeline Project/src/a.ts' }),
  );
});

it.each(['/unknown-name run', '/todo-pipeline run\necho done'])('keeps the fence %j a code block', (code) => {
  const { container } = render(reply(`\`\`\`sh\n${code}\n\`\`\``));
  expect(chips()).toEqual([]);
  expect(screen.getByTestId('chat-code-copy')).toBeInTheDocument();
  expect(container.querySelector('pre')!.textContent).toContain(code.split('\n')[0]);
});

it('waits for the skills catalog, and for the streamed name to be whole', async () => {
  catalog.loading = true;
  const early = render(reply('Run /domain-modeling first'));
  expect(chips()).toEqual([]);
  expect(early.container.textContent).toBe('Run /domain-modeling first');
  cleanup();

  catalog.loading = false;
  const { rerender, container } = render(reply('Run /domain-mod'));
  expect(chips()).toEqual([]);
  expect(container.textContent).toBe('Run /domain-mod');
  rerender(reply('Run /domain-modeling'));
  // The appended text is revealed over animation frames.
  await waitFor(() => expect(chips()).toEqual([DOMAIN]));
  expect(container.textContent).toBe('Run /domain-modeling');
});

// Only a reply's `MarkdownText` provides chips: the component map and the plugin alone do not.
const REVIEW = { file: '/app/globals.css', comments: [{ start: 43, code: 'a', body: 'Run /domain-modeling on this' }] };
it.each([
  ['a plan', <Prose text={'Start with /domain-modeling.'} />, 'Start with /domain-modeling.'],
  ['a plan’s inline code', <Prose text={'`/todo-pipeline run`'} />, '/todo-pipeline run'],
  ['a review comment', <ReviewCommentCard review={REVIEW} />, 'Run /domain-modeling on this'],
  [
    'a user’s message',
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkSmartActions]} components={markdownComponents}>
      {'Run /domain-modeling and `/todo-pipeline run`'}
    </ReactMarkdown>,
    'Run /domain-modeling and /todo-pipeline run',
  ],
])('draws no chip in %s', (_where, content, text) => {
  const { container } = render(<TooltipProvider>{content}</TooltipProvider>);
  expect(chips()).toEqual([]);
  expect(container.textContent).toContain(text);
});
