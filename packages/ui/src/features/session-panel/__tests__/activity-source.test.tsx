/** The jump from an Activity row to its place in the transcript: loaded, opened, scrolled to and focused, unless something else comes first. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface History {
  shownMessages: unknown[];
  historyGeneration: number;
  loadEarlier: (id: string) => Promise<boolean>;
}
const registry = vi.hoisted(() => ({ history: undefined as History | undefined }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { get: () => registry.history },
}));
import {
  ACTIVITY_JUMP_EVENT,
  cancelActivityJump,
  focusPendingRequest,
  jumpToActivitySource,
  type ActivityJump,
} from '../activity-source';

const scrollIntoView = vi.fn();
const scrolled = () => [...scrollIntoView.mock.instances];
/** What the transcript was asked to mount. */
let mounts: ActivityJump[] = [];
const onMount = (event: Event) => void mounts.push((event as CustomEvent<ActivityJump>).detail);

beforeEach(() => {
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
  mounts = [];
  window.addEventListener(ACTIVITY_JUMP_EVENT, onMount);
});
afterEach(() => {
  window.removeEventListener(ACTIVITY_JUMP_EVENT, onMount);
  document.body.innerHTML = '';
  registry.history = undefined;
});

const disclosure = (expanded: boolean) => `<button aria-expanded="${expanded}"></button>`;
const rowHtml = (id: string, inner = '') => `<div data-activity-id="${id}">${inner}</div>`;

/** Message m-1 in the chat column's transcript, beside another chat's. Its disclosures open, and a `template` shows with them. */
function transcript(html: string) {
  document.body.innerHTML = `<input /><div data-chat-column>
    <div data-mf-chat-thread data-mf-chat-id="other"><div data-message-id="m-1">${rowHtml('call-1')}</div></div>
    <div data-mf-chat-thread data-mf-chat-id="chat-1"><div data-message-id="m-1" tabindex="-1">${html}</div></div></div>`;
  const root = document.querySelector<HTMLElement>('[data-mf-chat-id="chat-1"]')!;
  root.addEventListener('click', ({ target }) => {
    const button = target as HTMLElement;
    button.setAttribute('aria-expanded', `${button.getAttribute('aria-expanded') === 'false'}`);
    const hidden = button.parentElement!.querySelector('template');
    hidden?.replaceWith(hidden.content);
  });
  return root;
}
it.each([
  ['the paragraph that holds the words', 'Refunds are missing', 1],
  ['the first of the blocks the words run over', 'missing in CSV. sign-in is slow.', 1],
  ['the whole message, when it no longer says so', 'something else', undefined],
])('goes to %s', async (_what, words, at) => {
  const root = transcript('<p>All pass.</p><p>And refunds\nare <b>missing</b> in CSV.</p><p>Sign-in is slow.</p>');
  expect(await jumpToActivitySource('chat-1', { messageId: 'm-1', words })).toBe('shown');
  const landed = at === undefined ? root.querySelector('[data-message-id]') : root.querySelectorAll('p')[at];
  expect(scrolled()).toEqual([landed]);
  expect(landed).toHaveAttribute('data-activity-flash');
});

const jump = (toolCallId?: string) => jumpToActivitySource('chat-1', { messageId: 'm-1', toolCallId });
function type() {
  const field = document.querySelector('input')!;
  field.focus();
  field.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

describe('jumpToActivitySource', () => {
  const group = `<div data-activity-group="call-0 call-1">${disclosure(false)}<template>${rowHtml('call-1')}</template></div>`;
  it.each([
    ['a closed row, opening it', 'call-1', rowHtml('call-1', disclosure(false)), '[data-activity-id]', 'button'],
    ['an open row, leaving it open', 'call-1', rowHtml('call-1', disclosure(true)), '[data-activity-id]', 'button'],
    ['a row of several calls', 'call-1', rowHtml('call-10') + rowHtml('call-0 call-1'), '[data-activity-id~="call-1"]'],
    ['a row its group renders once open', 'call-1', group, '[data-activity-id]'],
    ['the message, when it names no call', undefined, '<p>started</p>', '[data-message-id]'],
  ])('goes to %s, highlighted and focused', async (_case, call, html, row, control = row) => {
    const root = transcript(html);
    expect(await jump(call)).toBe('shown');
    expect(mounts[0]).toMatchObject({ chatId: 'chat-1', source: { messageId: 'm-1', toolCallId: call } });
    expect(scrolled()).toEqual([root.querySelector(row)]);
    expect(root.querySelector(row)).toHaveAttribute('data-activity-flash');
    expect(root.querySelector(control)).toHaveFocus();
    expect(root.querySelector('[aria-expanded="false"]')).toBeNull();
  });

  it('centres the row, or starts at its top when its end would be out of sight or behind the composer', async () => {
    const root = transcript(`${rowHtml('call-1')}<div data-chat-footer></div>`);
    Object.defineProperty(root, 'clientHeight', { value: 600 });
    const cases = [
      { height: 300, footer: 0, block: 'center' },
      { height: 300, footer: 200, block: 'start' },
      { height: 900, footer: 0, block: 'start' },
    ];
    for (const { height, footer, block } of cases) {
      root.querySelector('[data-activity-id]')!.getBoundingClientRect = () => ({ top: 0, height }) as DOMRect;
      const composer = root.querySelector('[data-chat-footer]')!;
      Object.defineProperty(composer, 'offsetHeight', { value: footer, configurable: true });
      await jump('call-1');
      expect(scrollIntoView, `${height}px, ${footer}px of composer`).toHaveBeenLastCalledWith(
        expect.objectContaining({ block }),
      );
    }
  });

  it('holds the transcript’s own scrolling until the scroll has ended', async () => {
    transcript(rowHtml('call-1'));
    let settled = false;
    let settledInScroll: boolean | undefined;
    scrollIntoView.mockImplementation(() => {
      void mounts[0]!.settled!.then(() => (settled = true));
      setTimeout(() => (settledInScroll = settled), 60);
    });
    await jump('call-1');
    await Promise.resolve();
    expect({ settledInScroll, settled }).toEqual({ settledInScroll: false, settled: true });
  });

  it('takes focus again when the row was remounted on the way', async () => {
    const root = transcript(rowHtml('call-1', disclosure(true)));
    const old = root.querySelector('button');
    scrollIntoView.mockImplementation(() => {
      root.querySelector('[data-message-id]')!.innerHTML = rowHtml('call-1', disclosure(true));
    });
    await jump('call-1');
    expect(root.querySelector('button')).not.toBe(old);
    expect(root.querySelector('button')).toHaveFocus();
  });
});

/** Puts the chat's history behind `loadEarlier`, with only m-1 and its call-1 loaded. */
function loaded(loadEarlier: History['loadEarlier']) {
  const call = { type: 'tool-call', toolCallId: 'call-1' };
  const shownMessages: unknown[] = [
    { id: 'm-0', content: 'Build it' },
    { id: 'm-1', content: [call] },
  ];
  registry.history = { shownMessages, historyGeneration: 0, loadEarlier };
}
/** Shows message m-2, whose only row is `toolCallId`'s. */
function arrive(root: HTMLElement, toolCallId: string, messages?: unknown[]) {
  registry.history!.shownMessages.unshift({ id: 'm-2', content: [{ type: 'tool-call', toolCallId, messages }] });
  root.insertAdjacentHTML('afterbegin', `<div data-message-id="m-2">${rowHtml(toolCallId, disclosure(false))}</div>`);
}

describe('jumpToActivitySource — a call that is not loaded', () => {
  it('loads the history up to the call and goes to the row it is in, its sub-agent’s', async () => {
    const root = transcript('');
    const loadEarlier = vi.fn(async () => {
      arrive(root, 'agent', [{ id: 'n', content: [{ type: 'tool-call', toolCallId: 'inner' }] }]);
      return true;
    });
    loaded(loadEarlier);
    expect(await jumpToActivitySource('chat-1', { toolCallId: 'inner' })).toBe('shown');
    expect(loadEarlier).toHaveBeenCalledExactlyOnceWith('inner');
    expect(scrolled()).toEqual([root.querySelector('[data-activity-id="agent"]')]);
  });

  it('reports a call the history does not hold, and a load that failed, without moving', async () => {
    transcript('');
    for (const answer of [false, true]) {
      loaded(async () => answer);
      expect(await jumpToActivitySource('chat-1', { toolCallId: 'call-2' })).toBe('missing');
    }
    loaded(() => Promise.reject(new Error('offline')));
    await expect(jumpToActivitySource('chat-1', { toolCallId: 'call-2' })).rejects.toThrow('offline');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('jumpToActivitySource — while its history loads', () => {
  /** A jump to call-2, whose history is held until `answer`. */
  function heldJump() {
    let answer: (found: boolean | Error) => void = () => {};
    loaded(
      () =>
        new Promise((resolve, reject) => {
          answer = (found) => (found instanceof Error ? reject(found) : resolve(found));
        }),
    );
    const onLocated = vi.fn();
    const outcome = jumpToActivitySource('chat-1', { toolCallId: 'call-2' }, onLocated);
    return { outcome, answer, onLocated };
  }

  it('moves nothing once the user started typing', async () => {
    const root = transcript('');
    const slow = heldJump();
    type();
    arrive(root, 'call-2');
    slow.answer(true);
    expect(await slow.outcome).toBe('superseded');
    expect(slow.onLocated).not.toHaveBeenCalled();
    expect(mounts).toEqual([]);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.querySelector('input')).toHaveFocus();
  });

  it('still lands when a field only has focus, after typing from before it was asked for', async () => {
    const root = transcript('');
    type();
    const slow = heldJump();
    arrive(root, 'call-2');
    slow.answer(true);
    expect(await slow.outcome).toBe('shown');
    expect(slow.onLocated).toHaveBeenCalledOnce();
  });

  it('claims nothing about a history that stopped loading because the session was left or reloaded', async () => {
    const stopped = (leave: boolean, answer: boolean | Error) => {
      const root = transcript('');
      const slow = heldJump();
      if (leave) root.remove();
      registry.history!.historyGeneration++;
      slow.answer(answer);
      return slow.outcome;
    };
    expect(await stopped(true, false)).toBe('superseded');
    expect(await stopped(true, new Error('detached'))).toBe('superseded');
    await expect(stopped(false, false)).rejects.toThrow('The session reloaded meanwhile. Try again.');
    await expect(stopped(false, true)).rejects.toThrow('The session reloaded meanwhile. Try again.');
  });
});

describe('jumpToActivitySource — superseded on its way', () => {
  it.each([
    ['its message mounts', 'm-3', 1, `<div data-message-id="m-3">${rowHtml('call-3', disclosure(false))}</div>`],
    ['it opens groups', 'm-1', 2, `<div data-activity-group="call-3">${disclosure(false)}</div>`],
  ])('opens nothing more while %s', async (_case, messageId, asked, html) => {
    const root = transcript('');
    const first = jumpToActivitySource('chat-1', { messageId, toolCallId: 'call-3' });
    await vi.waitFor(() => expect(mounts).toHaveLength(asked));
    cancelActivityJump();
    root.insertAdjacentHTML('beforeend', html);
    expect(await first).toBe('superseded');
    expect(root.querySelector('button')).toHaveAttribute('aria-expanded', 'false');
    expect(mounts).toHaveLength(asked);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does not highlight, scroll to or focus the row it had just opened', async () => {
    const root = transcript(rowHtml('call-1', disclosure(false)));
    root.querySelector('button')!.addEventListener('click', cancelActivityJump);
    expect(await jump('call-1')).toBe('superseded');
    expect(root.querySelector('[data-activity-flash]')).toBeNull();
    expect(document.body).toHaveFocus();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does not take focus back after its scroll', async () => {
    transcript(rowHtml('call-1', disclosure(true)));
    scrollIntoView.mockImplementation(() => {
      cancelActivityJump();
      (document.activeElement as HTMLElement).blur();
    });
    await jump('call-1');
    expect(document.body).toHaveFocus();
  });

  it('does not scroll back to its row while a later jump scrolls', async () => {
    const root = transcript(rowHtml('call-1') + rowHtml('call-2'));
    Object.defineProperty(root, 'clientHeight', { value: 600 });
    const [one, two] = [...root.querySelectorAll<HTMLElement>('[data-activity-id]')];
    // Out of place, so a jump that is still on corrects its scroll.
    one!.getBoundingClientRect = () => ({ top: -500, height: 20 }) as DOMRect;
    two!.getBoundingClientRect = () => ({ top: 100, height: 20 }) as DOMRect;
    const first = jump('call-1');
    await vi.waitFor(() => expect(scrolled()).toEqual([one]));
    await Promise.all([first, jump('call-2')]);
    expect(scrolled()).toEqual([one, two]);
    expect(two).toHaveFocus();
  });
});

it('focuses the first control of the request this chat shows, if any', () => {
  const root = transcript('');
  expect(focusPendingRequest('chat-1')).toBe(false);
  root.insertAdjacentHTML('beforeend', '<div data-chat-gate><button>Allow once</button><button>Deny</button></div>');
  expect(focusPendingRequest('chat-1')).toBe(true);
  expect(root.querySelector('button')).toHaveFocus();
});
