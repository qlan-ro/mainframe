import { useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEditor, type LexicalEditor } from 'lexical';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ComposerField } from '@/features/chat/composer/composer-field';
import { FIELD_MODES, RuntimeShell, type FieldMode } from '@/features/chat/composer/__tests__/composer-field-driver';
import { createLexicalComposerBridge } from '@/features/chat/composer/lexical/lexical-bridge';
import {
  beginBootRestore,
  BOOT_HOLD_MAX_MS,
  decideBootRestore,
  isBootRestoring,
  resetBootRestore,
} from '@/features/sessions/runtime/boot-restore';
import { useBootAutoSelect } from '@/features/sessions/ws/use-boot-auto-select';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { restoreConversations } from '@/store/conversation-tabs-persist';
import { useLayoutStore } from '@/store/layout';
import { openSideChatTab } from '@/features/side-chat/use-side-chat-tab';
import type { ChatTabRole, RunTab } from '@/store/run-pane';
import { ConversationTabBody } from '../ConversationTabBody';
import { openChatTab } from '../conversation-tabs';

const mode = vi.hoisted(() => ({ current: 'textarea' as FieldMode }));
const editorLoad = vi.hoisted(() => ({ pending: null as Promise<void> | null }));
type EditorField = typeof import('@/features/chat/composer/lexical/ComposerLexicalField').ComposerLexicalField;
vi.mock('@/features/chat/composer/lexical/lazy-fields', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/features/chat/composer/lexical/lazy-fields')>();
  const { lazy } = await import('react');
  const { ComposerLexicalField } = await import('@/features/chat/composer/lexical/ComposerLexicalField');
  const held = new WeakMap<Promise<void>, EditorField>();
  const heldUntil = (loaded: Promise<void>) => {
    const field = lazy(() => loaded.then(() => ({ default: ComposerLexicalField })));
    held.set(loaded, field as unknown as EditorField);
    return held.get(loaded)!;
  };
  return {
    ...original,
    LazyComposerLexicalField: (props: React.ComponentProps<EditorField>) => {
      const { pending } = editorLoad;
      const EditorField = pending ? (held.get(pending) ?? heldUntil(pending)) : ComposerLexicalField;
      return <EditorField {...props} />;
    },
  };
});
vi.mock('../SideChatTabBody', () => ({ SideChatTabBody: () => <Field /> }));
vi.mock('../ChatTabBody', () => ({ ChatTabBody: () => <Field /> }));
vi.mock('../SubagentTabBody', () => ({ SubagentTabBody: () => null }));

function Field({ fieldMode = mode.current }: { fieldMode?: FieldMode }) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [bridge] = useState(() => (fieldMode === 'chips' ? createLexicalComposerBridge() : null));
  return (
    <RuntimeShell>
      <ComposerField
        bridge={bridge}
        textareaRef={textareaRef}
        placeholder="Message"
        onKeyDown={() => {}}
        onEnter={() => {}}
        onShiftTab={() => {}}
      />
    </RuntimeShell>
  );
}

const tab = { id: 'restored', kind: 'chat', role: 'side', title: 'Side chat', chatId: 'side' } satisfies RunTab;

function restoredTab(): RunTab {
  return restoreConversations(null, {
    dir: 'v',
    flex: [1],
    panes: [{ id: 'pane', order: [tab.id], tabs: [tab], active: tab.id }],
  })!.panes[0]!.tabs[0]!;
}

function Window({ delayedList }: { delayedList?: readonly SessionItem[] }) {
  const [openTab, setOpenTab] = useState<RunTab | null>(() => (delayedList ? null : restoredTab()));
  const [mainThreadId, setMainThreadId] = useState<string | null>(null);
  const threads = {
    switchToThread: (id: string) => {
      setMainThreadId(id);
      setOpenTab(restoredTab());
    },
  } as unknown as Parameters<typeof useBootAutoSelect>[2];
  useBootAutoSelect(delayedList ?? [], mainThreadId, threads, false, !delayedList?.length);
  return (
    <>
      <div data-testid="main">
        <Field fieldMode="textarea" key={mainThreadId} />
      </div>
      {openTab && <ConversationTabBody tab={openTab} active />}
    </>
  );
}

beforeEach(() => {
  // jsdom does not move DOM focus when Lexical sets the selection.
  vi.spyOn(Object.getPrototypeOf(createEditor()) as LexicalEditor, 'focus').mockImplementation(function (
    this: LexicalEditor,
  ) {
    this.getRootElement()?.focus();
  });
});

afterEach(() => {
  cleanup();
  editorLoad.pending = null;
  resetBootRestore();
  vi.restoreAllMocks();
});

it('keeps the main composer focused when a restored tab editor loads after the hold ends', async () => {
  mode.current = 'chips';
  let release!: () => void;
  editorLoad.pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  beginBootRestore();
  await act(async () => {
    render(<Window />);
  });
  const side = within(screen.getByTestId('workspace-conversation-restored'));
  const main = within(screen.getByTestId('main')).getByTestId('chat-composer-input');
  expect(side.queryByTestId('chat-composer-input')).toBeNull();
  await act(async () => decideBootRestore(null));
  expect(isBootRestoring()).toBe(false);
  await act(async () => release());
  await side.findByTestId('chat-composer-input');
  expect(main).toHaveFocus();
});

it('keeps the main composer focused when boot auto-select gets the list after the hold expires', () => {
  mode.current = 'textarea';
  vi.useFakeTimers();
  try {
    beginBootRestore();
    const { rerender } = render(<Window delayedList={[]} />);
    act(() => vi.advanceTimersByTime(BOOT_HOLD_MAX_MS));
    expect(isBootRestoring()).toBe(false);
    const item = {
      id: 'saved',
      remoteId: 'saved',
      status: 'regular',
      custom: { updatedAt: 1 },
    } as unknown as SessionItem;
    rerender(<Window delayedList={[item]} />);
    const side = within(screen.getByTestId('workspace-conversation-restored'));
    expect(side.getByTestId('chat-composer-input')).toBeVisible();
    expect(within(screen.getByTestId('main')).getByTestId('chat-composer-input')).toHaveFocus();
  } finally {
    vi.useRealTimers();
  }
});

function Workspace() {
  const pane = useLayoutStore((state) => state.run?.panes[0]);
  return pane?.tabs
    .filter((entry) => entry.kind === 'chat')
    .map((entry) => <ConversationTabBody key={entry.id} tab={entry} active={entry.id === pane.active} />);
}

it.each(FIELD_MODES)('focuses the restored side %s composer on explicit reveal', async (fieldMode) => {
  mode.current = fieldMode;
  const previous = useLayoutStore.getState();
  const run = restoreConversations(null, {
    dir: 'v',
    flex: [1],
    panes: [{ id: 'pane', order: [tab.id], tabs: [tab], active: tab.id }],
  })!;
  const foreground = { id: 'other', kind: 'terminal', title: 'Terminal' } satisfies RunTab;
  const pane = run.panes[0]!;
  useLayoutStore.setState({
    activeSessionId: 'parent',
    run: { ...run, panes: [{ ...pane, tabs: [...pane.tabs, foreground], active: foreground.id }] },
  });
  try {
    render(
      <>
        <Field fieldMode="textarea" />
        <button onClick={() => openSideChatTab(tab.chatId, 'parent')}>Show side chat</button>
        <button onClick={() => useLayoutStore.getState().activateRunTab(pane.id, tab.id)}>Select tab</button>
        <Workspace />
      </>,
    );
    expect(screen.getByTestId('chat-composer-input')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: fieldMode === 'chips' ? 'Show side chat' : 'Select tab' }));
    const side = within(screen.getByTestId('workspace-conversation-restored'));
    await waitFor(() => expect(side.getByTestId('chat-composer-input')).toHaveFocus());
  } finally {
    cleanup();
    useLayoutStore.setState(previous);
  }
});

it.each(FIELD_MODES.flatMap((fieldMode) => (['side', 'session'] as const).map((role) => [fieldMode, role] as const)))(
  'gives the %s composer of a %s tab the keyboard when it is opened or picked, not when its session is shown again',
  async (fieldMode, role: ChatTabRole) => {
    mode.current = fieldMode;
    const previous = useLayoutStore.getState();
    useLayoutStore.setState({ activeSessionId: 'parent', run: null, sessions: new Map() });
    const show = (sessionId: string) => act(async () => useLayoutStore.getState().setActiveSession(sessionId));
    const composer = () => within(screen.getByTestId('workspace-conversation-chat-beside'));
    try {
      const view = render(<Workspace />);
      await act(async () => void openChatTab({ chatId: 'beside', role, title: 'Beside' }));
      await waitFor(() => expect(composer().getByTestId('chat-composer-input')).toHaveFocus());

      await show('another');
      expect(document.body).toHaveFocus();
      await show('parent');
      await composer().findByTestId('chat-composer-input');
      expect(document.body).toHaveFocus();

      const pane = useLayoutStore.getState().run!.panes[0]!;
      await act(async () => useLayoutStore.getState().activateRunTab(pane.id, 'chat-beside'));
      expect(composer().getByTestId('chat-composer-input')).toHaveFocus();

      // Settings takes the workspace off the page without a session switch.
      view.rerender(<></>);
      await act(async () => view.rerender(<Workspace />));
      await composer().findByTestId('chat-composer-input');
      expect(document.body).toHaveFocus();
    } finally {
      cleanup();
      useLayoutStore.setState(previous);
    }
  },
);

it.each([
  ['stays in the main composer of someone who types there', true],
  ['goes to the tab of someone who waits for it', false],
])('the keyboard %s while the composer of a tab they opened loads', async (_name, types) => {
  mode.current = 'chips';
  let release!: () => void;
  editorLoad.pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = useLayoutStore.getState();
  useLayoutStore.setState({ activeSessionId: 'parent', run: null, sessions: new Map() });
  try {
    render(
      <>
        <Field fieldMode="textarea" />
        <Workspace />
      </>,
    );
    const main = screen.getByTestId('chat-composer-input');
    await act(async () => void openChatTab({ chatId: 'beside', role: 'fork', title: 'Beside' }));
    if (types) fireEvent.keyDown(main, { key: 'a' });
    await act(async () => release());
    const beside = within(screen.getByTestId('workspace-conversation-chat-beside'));
    const composer = await beside.findByTestId('chat-composer-input');
    await waitFor(() => expect(types ? main : composer).toHaveFocus());
  } finally {
    cleanup();
    useLayoutStore.setState(previous);
  }
});
