/** The `/` and `@` pickers on the real assistant-ui composer: what they list, what a pick writes, which keys they take. */
import { useRef, type ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AssistantRuntimeProvider, ComposerPrimitive, useExternalStoreRuntime } from '@assistant-ui/react';
import type { ThreadMessage } from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';

// One reference per source, as the app's stores give: only a resolved fetch may re-list.
const source = vi.hoisted(() => ({
  slash: {
    skills: [
      {
        name: 'review',
        invocationName: 'tools:review',
        displayName: 'Code Check',
        description: 'Run before you launch',
      },
      { name: 'writer', displayName: 'Test Author', description: 'Drafts unit tests' },
    ],
    commands: [{ name: 'launch-config', description: 'Generate launch.json', source: 'mainframe' }],
  },
  agents: [
    { name: 'foo-agent', description: 'Does foo' },
    { name: 'rebar-helper', description: 'Helps with bar' },
  ],
  sessions: {
    items: [
      { id: 'chat-2', type: 'session', label: 'Foo refactor' },
      { id: 'chat-1', type: 'session', label: 'Old bar cleanup' },
    ],
    pathByChatId: new Map([['chat-2', '/tmp/chat-2.jsonl']]),
    refresh: vi.fn(),
  },
}));
const api = vi.hoisted(() => vi.fn());
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    port: 31415,
    state: { chatId: 'chat-1', chatConfig: { projectId: 'proj-1', adapterId: 'claude' } },
  }),
}));
vi.mock('@/features/sessions/runtime/draft-config', () => ({ useDraftConfig: () => undefined }));
vi.mock('@/features/skills/use-chat-skills', () => ({
  useChatSkills: () => ({ slash: source.slash }),
  useChatAgents: () => source.agents,
}));
vi.mock('@/lib/api/files', () => ({
  getSessionFiles: async () => [],
  searchFiles: (...args: unknown[]) => api('search', ...args),
  getFileTree: (...args: unknown[]) => api('tree', ...args),
  browseFilesystem: (...args: unknown[]) => api('browse', ...args),
}));
vi.mock('../../sessions/use-session-mention-source', () => ({ useSessionMentionSource: () => source.sessions }));

import { ComposerAddMenu } from '../../attachments/ComposerAddMenu';
import { useSessionReferences } from '../../sessions/session-reference-store';
import { ComposerTriggers } from '../ComposerTriggers';
import { useTriggerFieldAria } from '../trigger-field-aria-context';

const onNew = vi.fn(async () => {});

function Input(props: ComponentProps<typeof ComposerPrimitive.Input>) {
  return <ComposerPrimitive.Input {...useTriggerFieldAria()} {...props} />;
}

/** Nested as Composer.tsx nests it: the list anchors to the form, its single child. */
function Harness() {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const runtime = useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew });
  return (
    <TooltipProvider>
      <AssistantRuntimeProvider runtime={runtime}>
        <ComposerTriggers textareaRef={textareaRef}>
          <ComposerPrimitive.Root>
            <Input ref={textareaRef} data-testid="composer-input" />
            <ComposerAddMenu textareaRef={textareaRef} />
          </ComposerPrimitive.Root>
        </ComposerTriggers>
      </AssistantRuntimeProvider>
    </TooltipProvider>
  );
}

const input = () => screen.getByTestId<HTMLTextAreaElement>('composer-input');
const list = () => screen.queryByTestId('composer-trigger-popover');
const type = (value: string) =>
  fireEvent.change(input(), { target: { value, selectionStart: value.length, selectionEnd: value.length } });

const COMMAND = 'composer-command-item-launch-config';
const PLUGIN_SKILL = 'composer-skill-item-tools:review';
const SKILL = 'composer-skill-item-writer';
const FOO_AGENT = 'composer-file-item-foo-agent';
const BAR_AGENT = 'composer-file-item-rebar-helper';
const FOO_SESSION = 'composer-mention-session-chat-2';
const BAR_SESSION = 'composer-mention-session-chat-1';
const FILE = 'composer-file-item-src/bar.ts';
const SPACED_FILE = 'composer-file-item-docs/bar notes.md';
const DIR = 'composer-file-item-src/Components';
const SPACED_DIR = 'composer-file-item-src/my code';
const DIR_FILE = 'composer-file-item-src/config.ts';
/** What each row shows: its label, then its description. */
const TEXT: Record<string, string> = {
  [COMMAND]: 'launch-configGenerate launch.json',
  [PLUGIN_SKILL]: 'Code CheckRun before you launch',
  [SKILL]: 'Test AuthorDrafts unit tests',
  [FOO_AGENT]: 'foo-agentDoes foo',
  [BAR_AGENT]: 'rebar-helperHelps with bar',
  [FOO_SESSION]: 'Foo refactor',
  [BAR_SESSION]: 'Old bar cleanup',
  [FILE]: 'bar.tssrc',
  [SPACED_FILE]: 'bar notes.mddocs',
  [DIR]: 'Componentssrc',
  [SPACED_DIR]: 'my codesrc',
  [DIR_FILE]: 'config.tssrc',
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useSessionReferences.setState({ byThread: {} });
  api.mockImplementation(async (endpoint: string) =>
    endpoint === 'search'
      ? [
          { name: 'bar.ts', path: 'src/bar.ts', type: 'file', exact: false },
          { name: 'bar notes.md', path: 'docs/bar notes.md', type: 'file', exact: false },
        ]
      : [
          { name: 'Components', path: 'src/Components', type: 'directory' },
          { name: 'my code', path: 'src/my code', type: 'directory' },
          { name: 'config.ts', path: 'src/config.ts', type: 'file' },
        ],
  );
});

const ALL = { includeFiles: true, includeHidden: true };
it.each<[string, string[], unknown[]?]>([
  ['/', [COMMAND, PLUGIN_SKILL, SKILL]],
  ['/LAUNCH', [COMMAND, PLUGIN_SKILL]],
  ['/launch.json', [COMMAND]],
  ['/tools:rev', [PLUGIN_SKILL]],
  ['/writer', [SKILL]],
  ['/author', [SKILL]],
  ['/drafts', [SKILL]],
  ['@', [FOO_SESSION, BAR_SESSION, FOO_AGENT, BAR_AGENT]],
  ['@BAR', [FILE, SPACED_FILE, BAR_SESSION, BAR_AGENT], ['search', 31415, 'proj-1', 'BAR', 'chat-1']],
  ['@"notes"', [SPACED_FILE, FILE], ['search', 31415, 'proj-1', 'notes', 'chat-1']],
  ['@src/', [DIR, SPACED_DIR, DIR_FILE], ['tree', 31415, 'proj-1', 'src', 'chat-1']],
  ['@a/b/CO', [DIR, DIR_FILE], ['tree', 31415, 'proj-1', 'a/b', 'chat-1']],
  ['@"My Drive/co', [DIR, DIR_FILE], ['tree', 31415, 'proj-1', 'My Drive', 'chat-1']],
  ['@/co', [DIR, DIR_FILE], ['browse', 31415, '/', ALL]],
  ['@/Users/x/co', [DIR, DIR_FILE], ['browse', 31415, '/Users/x', ALL]],
  ['@~/co', [DIR, DIR_FILE], ['browse', 31415, '~', ALL]],
])('lists for %s, after one request at most', async (typed, expected, request) => {
  render(<Harness />);
  type(typed);
  const rows = () => within(list()!).getAllByRole('option');
  await waitFor(() => expect(rows().map((row) => row.dataset.testid)).toEqual(expected));
  expect(rows().map((row) => row.textContent)).toEqual(expected.map((id) => TEXT[id]));
  expect(api.mock.calls).toEqual(request ? [request] : []);
});

it.each([
  ['/', COMMAND, '/launch-config '],
  ['/', PLUGIN_SKILL, '/tools:review '],
  ['/', SKILL, '/writer '],
  ['@', FOO_AGENT, '@foo-agent '],
  ['@', FOO_SESSION, '@Foo refactor '],
  ['@BAR', FILE, '@src/bar.ts '],
  ['@BAR', SPACED_FILE, '@"docs/bar notes.md" '],
])('%s: picking %s writes "%s" and closes', async (typed, option, text) => {
  render(<Harness />);
  type(typed);
  fireEvent.click(await screen.findByTestId(option));
  await waitFor(() => expect(input()).toHaveValue(text));
  expect(list()).toBeNull();
  expect(onNew).not.toHaveBeenCalled();
});

it.each([
  [DIR, '@src/Components/', 'src/Components'],
  [SPACED_DIR, '@"src/my code/', 'src/my code'],
])('picking the directory %s leaves the token open and lists its contents', async (option, text, dir) => {
  render(<Harness />);
  type('@src/c');
  type('@src/');
  fireEvent.click(await screen.findByTestId(option));
  await waitFor(() => expect(input()).toHaveValue(text));
  expect(await screen.findByTestId(DIR_FILE)).toBeVisible();
  expect(api.mock.calls.map(([, , , listed]) => listed)).toEqual(['src', dir]);
});

it('asks for sessions again when the list opens, and ties a picked one to its transcript', async () => {
  render(<Harness />);
  type('/');
  expect(source.sessions.refresh).not.toHaveBeenCalled();
  type('@');
  type('@f');
  expect(source.sessions.refresh).toHaveBeenCalledOnce();
  fireEvent.click(await screen.findByTestId(FOO_SESSION));
  const recorded = Object.values(useSessionReferences.getState().byThread);
  expect(recorded).toEqual([{ 'Foo refactor': '/tmp/chat-2.jsonl' }]);
});

it.each([
  ['', '@', 'composer-add-mention', FOO_SESSION],
  ['hello', 'hello @', 'composer-add-mention', FOO_SESSION],
  ['', '/', 'composer-add-command', COMMAND],
])(
  'Add on the draft "%s" opens %s without submitting and Escape keeps the draft',
  async (draft, text, action, result) => {
    render(<Harness />);
    if (draft) type(draft);
    fireEvent.pointerDown(screen.getByTestId('composer-add-menu'), { button: 0 });
    fireEvent.click(await screen.findByTestId(action!));
    expect(await screen.findByTestId(result!)).toBeInTheDocument();
    expect(input()).toHaveFocus();

    const draftAndCaret = () => [input().value, input().selectionStart];
    expect(draftAndCaret()).toEqual([text, text.length]);
    fireEvent.keyDown(input(), { key: 'Escape' });
    await waitFor(() => expect(list()).toBeNull());
    expect(draftAndCaret()).toEqual([text, text.length]);
    expect(onNew).not.toHaveBeenCalled();
  },
);

// aui stops at a handled key before its submit branch, so only the real registry shows a swallowed Enter (todo #353).
it('Enter picks the highlighted row, and submits when the token matches nothing', async () => {
  render(<Harness />);
  type('/');
  await screen.findByTestId(COMMAND);
  fireEvent.keyDown(input(), { key: 'Enter', code: 'Enter' });
  await waitFor(() => expect(input()).toHaveValue('/launch-config '));
  expect(onNew).not.toHaveBeenCalled();

  type('/zzz');
  expect(list()).toBeNull();
  fireEvent.keyDown(input(), { key: 'Enter', code: 'Enter' });
  await waitFor(() => expect(onNew).toHaveBeenCalledOnce());
});

it('ties the input to the portalled list as a combobox, and a press in the input keeps it open', async () => {
  render(<Harness />);
  expect(input()).toHaveAttribute('role', 'combobox');
  expect(input()).toHaveAttribute('aria-expanded', 'false');
  expect(input()).not.toHaveAttribute('aria-controls');
  expect(input()).not.toHaveAttribute('aria-activedescendant');

  type('/');
  const first = await screen.findByTestId(COMMAND);
  expect(input()).toHaveAttribute('aria-expanded', 'true');
  expect(input()).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
  expect(input()).toHaveAttribute('aria-activedescendant', first.id);

  // Radix listens for outside presses from the next task on, and closes one task after the click.
  const nextTask = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)));
  await nextTask();
  fireEvent.pointerDown(input());
  fireEvent.click(input());
  await nextTask();
  expect(list()).toBeInTheDocument();
});
