/** The user's turn: what its text, chips, metadata and a failed send draw. The runtime, footer and attachments are stubs. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { HTMLAttributes } from 'react';
import type { Skill } from '@qlan-ro/mainframe-types';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import { TooltipProvider } from '@/components/ui/tooltip';
import { composeDraft } from '../../composer/draft-content/compose-message';
import { usePhoneUploads } from '../../controller/phone-uploads';
import { UserMessage } from '../UserMessage';

const state = vi.hoisted(() => ({
  message: {},
  skills: [] as object[],
  retry: vi.fn(),
  adapterId: 'claude',
  queued: {},
  openPlace: vi.fn(),
}));
vi.mock('@/features/sessions/open-session-place', () => ({ openSessionPlace: state.openPlace }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (selector: (s: unknown) => unknown) =>
    selector({ message: state.message, thread: { messages: [state.message] } }),
  MessagePrimitive: { Root: (props: HTMLAttributes<HTMLDivElement>) => <div {...props} /> },
}));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => ({ retryMessage: state.retry }),
  useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
    select({ queued: state.queued, state: { chatConfig: { permissionMode: 'yolo', adapterId: state.adapterId } } }),
}));
vi.mock('../../outbox/use-bring-back', () => ({ useTakeBack: () => async () => {} }));
vi.mock('../MessageFooter', () => ({ MessageFooter: () => <div data-testid="footer-stub" /> }));
vi.mock('../UserAttachments', () => ({ UserAttachments: () => <div data-testid="attachments-stub" /> }));
vi.mock('@/features/skills/use-chat-skills', async (original) => ({
  ...(await original<object>()),
  useChatSkills: () => ({ skills: state.skills, loading: false }),
}));

const REFERENCED = 'Referenced session @session[Fix foo]: /repo/a\n\nlook at @session[Fix foo] please';

function show(content: string | object[], mainframe?: MainframeMessageMeta) {
  state.message = {
    id: 'msg-test',
    createdAt: new Date(),
    content: typeof content === 'string' ? [{ type: 'text', text: content }] : content,
    metadata: { custom: { mainframe } },
  };
  return render(
    <TooltipProvider>
      <UserMessage />
    </TooltipProvider>,
  );
}
const bubble = () => screen.getByTestId('chat-user-bubble');

beforeEach(() => {
  state.skills = [];
  state.retry.mockClear();
});

describe('UserMessage', () => {
  it('draws its markdown in a bubble Find can locate, with its attachments and a footer', () => {
    const { container } = show('Just **regular** markdown');
    expect(screen.getByTestId('chat-user-message')).toHaveAttribute('data-message-id', 'msg-test');
    // The ID the daemon's history search gives this message (`user_message_id` in mainframe-acp).
    expect(screen.getByTestId('chat-user-message')).toHaveAttribute('data-search-item-id', 'message:0:top:msg-test');
    expect(container.querySelector('[data-text-part]')).toHaveTextContent('Just regular markdown');
    expect(bubble().querySelector('strong')).toHaveTextContent('regular');
    // A token longer than the card wraps instead of painting past its border (todo #298).
    expect(bubble()).toHaveClass('wrap-anywhere');
    expect(bubble().closest('[data-slot="bubble"]')).toHaveClass('max-w-[85%]');
    expect(screen.queryByTestId('chat-user-readmore-toggle')).toBeNull();
    expect(screen.getByTestId('attachments-stub')).toBeInTheDocument();
    expect(screen.getByTestId('footer-stub')).toBeInTheDocument();
  });

  it('says which picture is on its way under a message whose pictures the phone still sends', () => {
    const upload = { key: 'k1', chatId: 'c1', at: 3, total: 3, part: 0.4 };
    usePhoneUploads.setState({ uploads: [{ ...upload, key: 'another' }] });
    show('The total jumps', { clientId: 'k1' });
    expect(screen.queryByText(/Sending picture/)).toBeNull();
    act(() => usePhoneUploads.setState({ uploads: [upload] }));
    expect(screen.getByText('Sending picture 3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Sending picture 3 of 3' })).toHaveAttribute('aria-valuenow', '40');
    act(() => usePhoneUploads.setState({ uploads: [] }));
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('keeps bare paths and inline code in a prompt unlinked', () => {
    show('Read /repo/a.ts and `src/a.ts`');
    expect(bubble().textContent).toBe('Read /repo/a.ts and src/a.ts');
    expect(bubble().querySelector('a')).toBeNull();
  });

  it.each<[string, string, MainframeMessageMeta | undefined, string]>([
    ['the cleaned text over the raw one', 'raw', { cleanText: 'cleaned' }, 'cleaned'],
    ['a slash word that does not lead as text', '**note** /not-a-command', undefined, 'note /not-a-command'],
    ['an optimistic echo without its reference lines', REFERENCED, undefined, 'look at Fix foo please'],
    ['a confirmed echo without them', REFERENCED, { cleanText: REFERENCED }, 'look at Fix foo please'],
    [
      'a command’s text without them',
      '/review',
      { command: { name: 'review', source: 'commands', userText: `\n${REFERENCED}` } },
      '/reviewlook at Fix foo please',
    ],
  ])('draws %s', (_what, text, meta, shown) => {
    const { container } = show(text, meta);
    expect(bubble().textContent).toBe(shown);
    expect(container.querySelector('[data-slot="directive-text-chip"], [data-directive-type="command"]')).toBeNull();
  });

  it.each([
    ['after formatted text', '**check** this against @session[Fix foo] ok', 'fix-foo', ['Fix foo']],
    ['once per token', '@session[Foo] and again @session[Foo]', 'foo', ['Foo', 'Foo']],
    ['with a suffixed label', 'see @session[Foo Bar (2)] please', 'foo-bar-2', ['Foo Bar (2)']],
  ])('draws a session token as a chip of its label %s', (_where, text, slug, labels) => {
    show(text);
    const chips = screen.getAllByTestId(`chat-message-session-chip-${slug}`);
    expect(chips.map((chip) => [chip.tagName, chip.textContent])).toEqual(labels.map((label) => ['SPAN', label]));
    expect(bubble()).not.toHaveTextContent('@session[');
  });

  it('draws a leading slash token as a command chip without command metadata (todo #353)', () => {
    const { container } = show('/zzz do the thing');
    expect(container.querySelector('[data-directive-type="command"]')).toHaveTextContent('/zzz');
    expect(bubble()).toHaveTextContent('do the thing');
  });

  it('draws the quotes and notes under a command as such, not as marks', () => {
    const userText = 'the diff\n\n> the total\n\n**Notes**\n\n- `a.png`: make it blue';
    show('', { command: { name: 'review', source: 'commands', userText } });
    expect(bubble()).toHaveTextContent('/review');
    expect(screen.getByRole('listitem')).toHaveTextContent('a.png: make it blue');
    expect(bubble().textContent).not.toMatch(/\*\*|>/);
  });

  const SKILL = { id: 's', name: 'my-skill', invocationName: 'plugin:my-skill' } as Skill;
  it.each([
    ['commands', [SKILL], '/my-skill', 'lucide-wrench'],
    ['skills', [SKILL], '/plugin:my-skill', 'lucide-zap'],
    ['skills', [], '/my-skill', 'lucide-zap'],
  ])('badges a turn from %s with skills %o as %s', (source, skills, name, glyph) => {
    state.skills = skills;
    show('', { command: { name: 'my-skill', source, userText: 'do the thing' } });
    const badge = screen.getByText(name).closest('[data-slot="badge"]')!;
    expect([...badge.querySelectorAll('svg')].map((icon) => icon.classList.contains(glyph))).toEqual([true]);
  });

  it.each([
    ['an image', [{ type: 'image', image: 'data:image/png;base64,AAAA' }], undefined],
    ['a capture', [], { captures: [{ label: 'element1', imageName: 'element1.png' }] }],
  ])('draws %s without text as its extras alone', (_what, content, meta) => {
    show(content, meta);
    expect(screen.getByTestId('attachments-stub')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-user-bubble')).toBeNull();
  });

  it('draws a clear-context plan as its full-width marker, which opens on the plan', () => {
    show('Implement the following plan:\n\n# Dummy Plan\nSome body');
    const pill = screen.getByTestId('chat-plan-approved');
    expect(pill).toHaveTextContent('Plan approved implementing with Unattended·context cleared');
    expect(pill.closest('.w-full')).not.toBeNull();
    expect(screen.queryByTestId('chat-user-bubble')).toBeNull();
    expect(screen.queryByTestId('footer-stub')).toBeNull();
    fireEvent.click(pill);
    expect(screen.getByRole('heading', { name: 'Dummy Plan' })).toBeVisible();
    expect(screen.getByText('Some body')).toBeVisible();
  });

  it('end-aligns a review comment’s card itself (todo #362)', () => {
    show('raw', {
      reviewComment: { file: 'docs/x.md', comments: [{ start: 13, code: 'code', body: 'comment here' }] },
    });
    // MessageContent end-aligns only children with the kit's `data-slot`, which the card has not.
    expect(screen.getByTestId('chat-user-review-comment')).toHaveClass('self-end');
  });
});

describe('a failed send', () => {
  const remedy = 'unarchive_native_session';
  it.each<[string, MainframeMessageMeta, string[]]>([
    ['offers Retry', { error: 'Not authorized' }, ['Retry', 'Remove']],
    // A text-only retry would drop the attachments that are back in the composer.
    ['offers Unarchive for an archived thread', { error: 'Archived', remedy }, ['Unarchive', 'Retry', 'Remove']],
  ])('%s', (_what, meta, actions) => {
    show('Hello', { pending: true, clientId: 'c1', ...meta });
    expect(screen.getByTestId('chat-user-message-send-failed')).toHaveTextContent('Failed to send');
    expect(screen.getByTestId('chat-user-message-send-error')).toHaveTextContent(meta.error!);
    expect(screen.queryAllByRole('button').map((button) => button.textContent)).toEqual(actions);
  });

  it('retries by client id, with the remedy from Unarchive', () => {
    show('Hello', { clientId: 'c1', error: 'Archived', remedy });
    fireEvent.click(screen.getByTestId('chat-user-message-retry'));
    expect(state.retry).toHaveBeenLastCalledWith('c1');
    fireEvent.click(screen.getByTestId('chat-user-message-unarchive'));
    expect(state.retry).toHaveBeenLastCalledWith('c1', remedy);
  });
});

it('keeps the question visible while a long quote folds separately', () => {
  show('> ' + 'long '.repeat(300) + '\n> end of quote\n\nExplain **this**');
  expect(screen.queryByTestId('chat-user-readmore-toggle')).toBeNull();
  expect(screen.getByText('this')).toBeVisible();
  fireEvent.click(screen.getByTestId('chat-sent-quote'));
  expect(screen.getByTestId('chat-sent-quote')).toHaveAttribute('aria-expanded', 'true');
  expect(bubble()).toHaveTextContent('end of quote');
});

it('names the session a pasted answer was copied in, and goes back to it there', () => {
  const from = { title: 'Refunds [late] *again*', place: { chatId: 'chat-2', messageId: 'a1' } };
  show(composeDraft('Tell customers.', {}, [{ id: 'q', kind: 'quote', quote: 'A day late.', note: '', from }]).body);
  expect(bubble()).toHaveTextContent('Tell customers.');
  fireEvent.click(screen.getByTestId('chat-sent-quote'));
  fireEvent.click(screen.getByRole('link', { name: 'Refunds [late] *again*' }));
  expect(state.openPlace).toHaveBeenCalledExactlyOnceWith(from.place);
});

it('links file mentions, including quoted names', () => {
  show('see @Layout.tsx and @"src/with space.ts"');
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('data-file-path'))).toEqual([
    'Layout.tsx',
    'src/with space.ts',
  ]);
});

it('is not claimed for a send still pending, which has no footer: the queue owns its actions', () => {
  show('Hello', { pending: true, queued: true, clientId: 'c1' });
  expect(screen.queryByTestId('chat-user-message-send-failed')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByTestId('footer-stub')).toBeNull();
});

it.each([
  ['claude', undefined, 'The agent reads it when this step ends.', 1],
  ['codex', undefined, 'The agent reads it when this step ends.', 0],
  ['codex', 'Waiting for compaction to finish', 'Waiting for compaction to finish.', 1],
])(
  'says a steered message to %s (held: %s) is unread after a second, until read',
  (adapterId, held, why, takeBacks) => {
    vi.useFakeTimers({ now: new Date('2027-01-04T10:00:00Z') });
    state.adapterId = adapterId;
    state.queued = { 'msg-test': { messageId: 'msg-test', pauseReason: held } };
    show('Skip the old browsers', { queued: true, steered: true });
    act(() => vi.advanceTimersByTime(900));
    expect(screen.queryByTestId('chat-user-message-unread')).toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByTestId('chat-user-message-unread')).toHaveTextContent(`Not read yet. ${why}`);
    expect(screen.queryAllByRole('button', { name: 'Take back' })).toHaveLength(takeBacks);
    cleanup();
    show('Skip the old browsers', { steered: true });
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.queryByTestId('chat-user-message-unread')).toBeNull();
    vi.useRealTimers();
  },
);
