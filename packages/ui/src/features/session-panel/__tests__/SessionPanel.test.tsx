/** The session panel in its chat column: where its toggle and the column's width put it, what dismisses it, its sections. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const identity = vi.hoisted(() => ({ chatId: 'chat-9' as string | undefined }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ ...identity }) }));
function stub(key: string) {
  return ({ port }: { port?: number }) => <div data-section={key}>{port}</div>;
}
vi.mock('../PullRequestsSection', () => ({ PullRequestsSection: stub('prs') }));
vi.mock('../PlanSection', () => ({
  PlanSection: (plan: { open: boolean; onToggle: () => void }) => (
    <button data-section="plan" aria-label="Steps" aria-expanded={plan.open} onClick={plan.onToggle} />
  ),
}));
vi.mock('../ActivitySection', () => ({ ActivitySection: stub('activity') }));
vi.mock('../BookmarksSection', () => ({ BookmarksSection: stub('bookmarks') }));
vi.mock('../LaunchSection', () => ({ LaunchSection: stub('launch') }));
vi.mock('../ContextSections', () => ({
  SessionContextProvider: ({ children }: { children: ReactNode }) => children,
  MemorySection: stub('memory'),
  MentionsSection: stub('mentions'),
  SkillsSection: stub('skills'),
  AttachmentsSection: stub('attachments'),
}));
vi.mock('../TasksSection', () => ({ TasksSection: stub('tasks') }));

import { TooltipProvider } from '@/components/ui/tooltip';
import { beginBootRestore, decideBootRestore, resetBootRestore } from '@/features/sessions/runtime/boot-restore';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useDirectory } from '@/features/projects/bot-listings';
import { useUiPrefs } from '@/store/ui-prefs';
import { usePanelControl } from '../panel-control-store';
import { SessionPanel } from '../SessionPanel';
import { SessionPanelToggle } from '../SessionPanelToggle';
import { useSessionPanelState } from '../use-session-panel-state';

/** The chat column under its header, or what stands in its place while the app starts. */
function Column({ starting = false }: { starting?: boolean }) {
  const state = useSessionPanelState('main');
  if (starting) return null;
  return (
    <div data-surface="chat">
      <SessionPanelToggle columnId="main" testId="toggle" tourAnchor />
      <div ref={state.hostRef} data-testid="column" data-chat-column>
        <SessionPanel state={state} />
        <div data-testid="composer" data-chat-footer />
      </div>
    </div>
  );
}

type Resized = (entries: { contentRect: { width: number } }[]) => void;
const observers = new Set<FakeResizeObserver>();
class FakeResizeObserver {
  elements = new Set<Element>();
  constructor(readonly notify: Resized) {
    observers.add(this);
  }
  observe = (element: Element) => this.elements.add(element);
  unobserve = (element: Element) => this.elements.delete(element);
  disconnect = () => observers.delete(this);
}
function setWidth(width: number) {
  const column = screen.getByTestId('column');
  act(() => observers.forEach((each) => each.elements.has(column) && each.notify([{ contentRect: { width } }])));
}

const show = (column = <Column />) =>
  render(column, {
    wrapper: ({ children }) => (
      <DaemonPortProvider port={31415}>
        <TooltipProvider>{children}</TooltipProvider>
      </DaemonPortProvider>
    ),
  });
const mode = () => screen.queryByTestId('session-panel-root')?.getAttribute('data-mode') ?? 'hidden';
const toggle = () => screen.getByTestId('toggle');
const isOpen = () => useUiPrefs.getState().sessionPanelOpen;
const sections = () => [...document.querySelectorAll('[data-section]')].map((el) => el.getAttribute('data-section'));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  observers.clear();
  identity.chatId = 'chat-9';
  useUiPrefs.setState({ sessionPanelOpen: true, sessionPanelSections: {}, sessionPanelHiddenSections: [] });
  usePanelControl.setState({ overlayOpen: {}, fits: {} });
  useDirectory.setState({ entries: new Map() });
});
afterEach(() => {
  vi.restoreAllMocks();
  resetBootRestore();
});

describe('SessionPanel — docked, floating or hidden', () => {
  it('docks beside the transcript from 1044px on, in a column that mounted late or was replaced', () => {
    // A cold boot shows its initializing branch first: the column is not there for the first commit.
    const { rerender } = show(<Column starting />);
    rerender(<Column />);
    expect(mode()).toBe('hidden');
    setWidth(1043);
    expect(mode()).toBe('hidden');
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    setWidth(1044);
    expect(mode()).toBe('inline');
    expect(screen.getByRole('complementary', { name: 'Session panel' }).firstChild).toHaveStyle({ width: '300px' });
    expect(screen.queryByTestId('session-panel-scrim')).toBeNull();
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(toggle()).toHaveAttribute('data-tut', 'session-rail');

    // Even a panel that floated waits for the new column's width.
    setWidth(1000);
    fireEvent.click(toggle());
    rerender(<Column starting />);
    rerender(<Column />);
    expect(mode()).toBe('hidden');
    expect(observers.size).toBe(1);
    setWidth(1600);
    expect(mode()).toBe('inline');
  });

  it('stays away from a coordinator’s chat, which has the project’s page beside it, but not from another bot’s', () => {
    const bots = [{ chatId: 'chat-9', coordinator: true }, { chatId: 'chat-8' }];
    useDirectory.setState({ entries: new Map([['p', { loading: false, data: { bots } as never }]]) });
    const { rerender } = show();
    setWidth(1600);
    expect(mode()).toBe('hidden');
    identity.chatId = 'chat-8';
    rerender(<Column key="bot" />);
    setWidth(1600);
    expect(mode()).toBe('inline');
  });

  it('closes and opens from its toggle alone, and stays closed for the rest of the run', () => {
    show();
    setWidth(1600);
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mode()).toBe('inline');
    fireEvent.click(toggle());
    expect(mode()).toBe('hidden');
    expect(isOpen()).toBe(false);
    expect(toggle()).toHaveAccessibleName('Show session details');
    setWidth(1000);
    setWidth(1600);
    expect(mode()).toBe('hidden');
    fireEvent.click(toggle());
    expect(mode()).toBe('inline');
    expect(toggle()).toHaveAccessibleName('Hide session details');
  });

  it('floats above the composer from its toggle in a narrow column, whether it was open out of sight or closed', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const top = this.hasAttribute('data-chat-footer') ? 640 : 0;
      return { top, bottom: 800, height: 800 - top } as DOMRect;
    });
    show();
    setWidth(1000);
    fireEvent.click(toggle());
    expect(screen.getByRole('dialog', { name: 'Session panel' })).toHaveStyle({ width: '300px' });
    expect(screen.getByTestId('session-panel-root')).toHaveStyle({ bottom: '168px' });
    fireEvent.click(toggle());
    expect(mode()).toBe('hidden');
    expect(isOpen()).toBe(false);
    setWidth(1600);
    fireEvent.click(toggle());
    setWidth(1000);
    fireEvent.click(toggle());
    expect(mode()).toBe('overlay');
    setWidth(1600);
    expect(mode()).toBe('inline');
    setWidth(1000);
    expect(mode()).toBe('hidden');
  });

  it.each([
    [1600, 'inline', 'observed'],
    [700, 'hidden', 'observed'],
    [700, 'hidden', 'pending'],
  ])('restores at %ipx as %s with resize %s', (width, expected, resize) => {
    useUiPrefs.setState({ sessionPanelOpen: false });
    beginBootRestore();
    show();
    setWidth(1600);
    expect(mode()).toBe('hidden');
    Object.defineProperty(screen.getByTestId('column'), 'clientWidth', { value: width });
    if (resize === 'observed') setWidth(width);
    act(() => decideBootRestore(null));
    expect(mode()).toBe(expected);
    expect(isOpen()).toBe(expected === 'inline');
  });

  it('is shown for Activity, docked or floating, with that section turned back on', () => {
    useUiPrefs.setState({ sessionPanelOpen: false, sessionPanelHiddenSections: ['activity', 'launch'] });
    const reveal = () => act(() => usePanelControl.getState().revealActivity('main'));
    show();
    setWidth(1000);
    reveal();
    expect(mode()).toBe('overlay');
    expect(sections()).toContain('activity');
    expect(sections()).not.toContain('launch');

    setWidth(1600);
    fireEvent.click(toggle());
    reveal();
    expect(mode()).toBe('inline');
    setWidth(1000);
    expect(mode()).toBe('hidden');
  });
});

describe('SessionPanel — dismissed while it floats', () => {
  const others = document.createElement('div');
  beforeEach(() => {
    document.body.append(others);
    show();
    setWidth(1000);
    fireEvent.click(toggle());
  });
  afterEach(() => others.replaceChildren());
  /** Adds an element beside the app, and returns what is pressed in it. */
  function beside(html: string) {
    others.insertAdjacentHTML('beforeend', html);
    const added = others.lastElementChild as HTMLElement;
    return (added.firstElementChild as HTMLElement | null) ?? added;
  }

  it('stays for a press in it, in what it opened, and on what stays usable beside it', () => {
    const presses: [string, Element][] = [
      ['the panel', screen.getByRole('heading', { name: 'Session' })],
      ['the composer under it', screen.getByTestId('composer')],
      ['its toggle, which closes it itself', toggle()],
      ['a scrollbar thumb', beside('<div class="mf-scrollbar"><span></span></div>')],
      ['a menu', beside('<div role="menu"><div></div></div>')],
      ['a popover', beside('<div data-radix-popper-content-wrapper></div>')],
      ['a dialog', beside('<div role="dialog"></div>')],
      ['the backdrop of a dialog', beside('<div data-slot="dialog-overlay"></div>')],
    ];
    for (const [where, target] of presses) {
      fireEvent.pointerDown(target);
      expect(mode(), where).toBe('overlay');
    }
  });

  it('goes on a press elsewhere, still open for next time, and leaves focus where the press put it', async () => {
    fireEvent.pointerDown(screen.getByTestId('session-panel-scrim'));
    expect(mode()).toBe('hidden');
    expect(isOpen()).toBe(true);
    await waitFor(() => expect(toggle()).toHaveFocus());

    fireEvent.click(toggle());
    // Another column's composer.
    const input = beside('<div data-chat-footer><input /></div>');
    fireEvent.pointerDown(input);
    input.focus();
    expect(mode()).toBe('hidden');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(input).toHaveFocus();
  });

  it('goes on an Escape that nothing else takes, and gives focus back to its toggle', () => {
    const escape = (target: Element | Document) => fireEvent.keyDown(target, { key: 'Escape' });
    document.addEventListener('keydown', (event) => event.preventDefault(), { capture: true, once: true });
    escape(screen.getByRole('dialog'));
    expect(mode()).toBe('overlay');
    const dialog = beside('<div role="dialog" data-state="open"></div>');
    escape(document);
    expect(mode()).toBe('overlay');
    dialog.remove();

    escape(document);
    expect(mode()).toBe('hidden');
    expect(toggle()).toHaveFocus();
  });
});

describe('SessionPanel — sections', () => {
  it('lists every section in order, and only the project’s before the first message', () => {
    const { unmount } = show();
    setWidth(1600);
    expect(sections().join(' ')).toBe('prs plan activity bookmarks launch memory mentions skills attachments tasks');
    const onPort = screen.getAllByText('31415').map((el) => el.getAttribute('data-section'));
    expect(onPort).toEqual(['launch', 'attachments']);
    const plan = screen.getByRole('button', { name: 'Steps' });
    expect(plan).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(plan);
    expect(plan).toHaveAttribute('aria-expanded', 'true');
    expect(useUiPrefs.getState().sessionPanelSections).toEqual({ plan: true });

    unmount();
    identity.chatId = undefined;
    show();
    setWidth(1600);
    expect(sections()).toEqual(['memory', 'skills', 'tasks']);
    act(() => useUiPrefs.setState({ sessionPanelHiddenSections: ['memory', 'skills', 'tasks'] }));
    expect(screen.getByTestId('session-panel-none')).toHaveTextContent('Every section is turned off');
  });

  it('turns a section off and on from the Sections menu, which stays open', async () => {
    show();
    setWidth(1600);
    await userEvent.click(screen.getByRole('button', { name: 'Sections' }));
    const labels = screen.getAllByRole('menuitemcheckbox').map((item) => item.textContent);
    expect(labels.join(', ')).toBe(
      'Pull requests, Plan, Activity, Bookmarks, Launch, Memory files, Mentioned files, Skills, Attachments, Project tasks',
    );
    const launch = () => screen.getByRole('menuitemcheckbox', { name: 'Launch' });
    await userEvent.click(launch());
    expect(launch()).not.toBeChecked();
    expect(sections()).not.toContain('launch');
    await userEvent.click(launch());
    expect(sections()).toContain('launch');
  });
});
