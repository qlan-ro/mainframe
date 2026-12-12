/** ⌘. (chat.stop) stops the conversation that last had the focus, if it is on screen, and nothing from elsewhere. */
import { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { useConfirmBridge, requestConfirm } from '@/lib/confirm-bridge';
import { conversationProps } from '@/lib/conversation-focus';
import { useTrackConversationFocus } from '@/app/use-track-conversation-focus';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';

vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

import { useStopShortcut } from '../use-stop-shortcut';

const stopped: string[] = [];

function Composer({ chat, running = true }: { chat: string; running?: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  useStopShortcut(anchor, () => stopped.push(chat), running);
  return (
    <>
      <span ref={anchor} hidden />
      <textarea aria-label={`message ${chat}`} />
      <p>transcript {chat}</p>
      <Popover>
        <PopoverTrigger>popover {chat}</PopoverTrigger>
        <PopoverContent>
          <input aria-label={`in popover ${chat}`} />
        </PopoverContent>
      </Popover>
      <DropdownMenu>
        <DropdownMenuTrigger>menu {chat}</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>item {chat}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog>
        <DialogTrigger>dialog {chat}</DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Dialog</DialogTitle>
          <input aria-label={`in dialog ${chat}`} />
        </DialogContent>
      </Dialog>
    </>
  );
}

interface TabSpec {
  chat: string;
  running?: boolean;
  hidden?: boolean;
  /** The workspace is sliding out. */
  leaving?: boolean;
}
interface World {
  column?: string | null;
  columnRunning?: boolean;
  tabs?: TabSpec[];
}

function App({ column = 'main', columnRunning = true, tabs = [] }: World) {
  useShortcutDispatcher();
  useTrackConversationFocus();
  return (
    <>
      {column !== null && (
        <div {...conversationProps(column)}>
          <Composer chat={column} running={columnRunning} />
        </div>
      )}
      {tabs.map(({ chat, running, hidden, leaving }) => (
        <div key={chat} inert={leaving}>
          <div
            {...conversationProps(chat)}
            data-conversation-tab={hidden ? 'hidden' : 'active'}
            inert={hidden}
            tabIndex={-1}
            data-testid={`tab ${chat}`}
          >
            <Composer chat={chat} running={running} />
          </div>
        </div>
      ))}
      <div data-conversation-tab="active">
        <button>agent steps</button>
      </div>
      <textarea aria-label="terminal" />
      <div className="cm-editor">
        <textarea aria-label="editor" />
      </div>
      <button>sidebar</button>
      <button>settings</button>
      <p>files</p>
      <Dialog>
        <DialogTrigger>open palette</DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Commands</DialogTitle>
          <input aria-label="command palette" />
        </DialogContent>
      </Dialog>
      <ConfirmDialogHost />
    </>
  );
}

/** A button by its text, a field by its label. */
const find = (name: string) => screen.queryByLabelText(name) ?? screen.getByText(name);

function pressStop(): string[] {
  stopped.length = 0;
  fireEvent.keyDown(document.activeElement ?? document.body, { code: 'Period', key: '.', metaKey: true });
  return [...stopped];
}

const VERBS: Record<string, (name: string) => unknown> = {
  focus: (name) => act(() => find(name).focus()),
  blur: () => act(() => (document.activeElement as HTMLElement).blur()),
  click: (name) => fireEvent.click(find(name)),
  press: (name) => fireEvent.pointerDown(find(name)),
  type: (name) => fireEvent(find(name), new InputEvent('beforeinput', { bubbles: true, data: 'x' })),
  compose: (name) => fireEvent.compositionStart(find(name)),
  confirm: (title) => act(() => void requestConfirm({ title })),
  /** The focus is still there. */
  holds: (name) => expect(find(name)).toHaveFocus(),
  /** ⌘. stops this chat and no other. */
  stops: (chat) => expect(pressStop()).toEqual(chat === 'nothing' ? [] : [chat]),
};

const BESIDE: World = { tabs: [{ chat: 'a' }, { chat: 'b' }] };

/** "verb name, verb name", and where a world stands between, what shows next. The first one defaults to BESIDE. */
type Story = (string | World)[];
function play(...story: Story) {
  const view = render(<App {...(typeof story[0] === 'string' ? BESIDE : story[0])} />);
  for (const part of story) {
    if (typeof part !== 'string') view.rerender(<App {...part} />);
    for (const step of typeof part === 'string' ? part.split(', ') : []) {
      const [verb = '', ...words] = step.split(' ');
      const name = words.join(' ');
      if (verb.startsWith('key:')) fireEvent.keyDown(find(name), { key: verb.slice(4) });
      else VERBS[verb]!(name);
    }
  }
  return view;
}

beforeEach(() => useConfirmBridge.setState({ pending: null }));

describe('the conversation that last had the focus', () => {
  it.each<[string, ...Story]>([
    [
      'is the one stopped, of the column and two zones',
      'focus message main, stops main, focus message a, stops a, focus message b, stops b, focus message a, stops a',
    ],
    ['keeps it when the focus falls to nothing', 'focus message a, blur, stops a'],
    [
      'is stopped whether or not it runs, and no other in its place',
      { tabs: [{ chat: 'a', running: false }] },
      'focus message a, stops a',
    ],
    [
      'owns the popover it opens, until it is closed',
      'focus message main, click popover a, focus in popover a, stops a',
      { tabs: [{ chat: 'b' }] },
      'stops nothing',
    ],
    ['owns the dialog it opens', 'focus message main, click dialog a, focus in dialog a, stops a'],
    ['owns the menu it opens', 'focus message main, focus menu a, key:Enter menu a, focus item a, stops a'],
    [
      'owns a confirmation the app shows for it, and no other surface’s',
      'focus message a, confirm Discard?, focus Cancel, stops a, press Cancel, stops a',
      'press files, holds Cancel, stops nothing',
      'click Cancel, focus sidebar, confirm Delete?, focus Cancel, stops nothing',
    ],
    ...['agent steps', 'terminal', 'editor', 'sidebar', 'settings'].map((name): [string, string] => [
      `loses it to another surface: ${name}`,
      `focus message a, focus ${name}, stops nothing, blur, stops nothing, focus message a, stops a`,
    ]),
    [
      'loses it to the command palette',
      'focus message a, click open palette, focus command palette, stops nothing',
      'key:Escape command palette, focus message a, stops a',
    ],
    [
      'loses it to settings in the chat’s place, also once the chat is back',
      {},
      'focus message main',
      { column: null },
      'focus settings, stops nothing, blur',
      {},
      'stops nothing, focus message main, stops main',
    ],
  ])('%s', (_name, ...story) => void play(...story));
});

describe('a press that moves no focus', () => {
  const KEYS = ['Shift', 'CapsLock', 'F5', 'Escape'].map((key) => `key:${key} message a`).join(', ');
  it.each<[string, ...Story]>([
    [
      'counts with the focus on nothing, until something has the focus',
      'focus message a, blur, press files, stops nothing, press transcript b, stops b, focus message a, blur, stops a',
    ],
    [
      'counts over the focus that stayed behind',
      'focus message a, press files, stops nothing, press transcript b, stops b',
    ],
    ...['type', 'compose'].map((enter): [string, string] => [
      `gives way to text where the focus is (${enter}), not to a mere key`,
      `focus message a, press transcript b, ${KEYS}, stops b, ${enter} message a, stops a`,
    ]),
    [
      'gives way to the focus once the pressed one is behind another tab',
      'focus message a, press transcript b',
      { tabs: [{ chat: 'a' }, { chat: 'b', hidden: true }] },
      'holds message a, stops a',
    ],
    [
      'gives way to the chat that takes the place of the pressed one, where the focus stayed',
      { column: 'a' },
      'focus message a, press transcript a',
      { column: 'c' },
      'holds message c, stops c',
    ],
  ])('%s', (_name, ...story) => void play(...story));
});

describe('a conversation that had the focus but is off screen', () => {
  it.each<[string, ...Story]>([
    [
      'is not stopped behind another tab, nor another, until it is back',
      'focus message a, blur',
      { tabs: [{ chat: 'a', hidden: true }, { chat: 'b' }] },
      'stops nothing',
      BESIDE,
      'stops a',
    ],
    ['is not stopped once closed', 'focus message a, blur', { tabs: [{ chat: 'b' }] }, 'stops nothing'],
    [
      'is not stopped in a workspace on its way out',
      'focus message a, blur',
      { tabs: [{ chat: 'a', leaving: true }] },
      'stops nothing',
    ],
    [
      'is not the column’s next session, until that has the focus',
      {},
      'focus message main, blur',
      { column: 'other' },
      'stops nothing, focus message other, stops other',
    ],
    [
      'gives way to the session shown under the focus',
      {},
      'focus message main',
      { column: 'other' },
      'holds message other, stops other',
    ],
    [
      'is found where it shows now: in a tab beside the column',
      {},
      'focus message main, blur',
      { column: 'other', tabs: [{ chat: 'main' }] },
      'stops main',
    ],
    [
      'is not stopped when the column is hidden, nor the tab beside it',
      { tabs: [{ chat: 'a' }] },
      'focus message main, blur',
      { column: null, tabs: [{ chat: 'a' }] },
      'stops nothing',
    ],
  ])('%s', (_name, ...story) => void play(...story));
});

describe('with no conversation focused since load', () => {
  it.each<[string, World]>([
    ['main', { tabs: [{ chat: 'a', running: false }] }],
    ['nothing when another runs too', { tabs: [{ chat: 'a' }] }],
    ['nothing when another runs behind a tab', { tabs: [{ chat: 'a', hidden: true }] }],
    ['nothing when only a chat tab runs', { columnRunning: false, tabs: [{ chat: 'a' }] }],
    ['nothing when none runs', { columnRunning: false }],
    ['nothing when the column is hidden', { column: null, tabs: [{ chat: 'a' }] }],
  ])('stops %s', (name, world) => void play(world, `stops ${name.split(' ')[0]}`));

  it('is over once any has had the focus, and starts over with the shell', () => {
    const tab = { tabs: [{ chat: 'a', running: false }] };
    play(tab, 'focus message a, blur', {}, 'stops nothing').unmount();
    play({}, 'stops main');
  });
});
