/** The editor shell, driven through the nav and data stores and judged by what it sends to the gateway. */
import { useEffect, useState } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

import { resetDaemonScopedStores } from '@/features/daemon/reset-daemon-scoped-stores';
import { requestConfirm } from '@/lib/confirm-bridge';
import { getActiveDaemon, setActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { buildLocalTarget } from '@/lib/daemon/local-target';

import type { AutomationStep, AutomationSummary } from '../../contract';

import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { AutomationEditor } from '../AutomationEditor';
import { click } from './recipe-harness';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: vi.fn() }));
const active = vi.hoisted(() => ({ projectId: undefined as string | undefined }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => active }));
vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm: vi.fn() }));
vi.mock('@/lib/toast', () => ({
  mfToast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn(), dismissIfActive: vi.fn() },
}));

import { CATALOG, open } from './editor-harness';
const NOTIFY: AutomationStep = { id: 'n1', kind: 'notify', message: ['hi'] };
beforeEach(() => {
  vi.mocked(requestConfirm).mockReset();
  useAutomationsNav.setState({ detailsAutomationId: null, selectedRunId: null, editorDirty: false });
  useAutomationsStore.setState({ catalog: CATALOG, scopeProjectId: null });
});

const nav = () => useAutomationsNav.getState();
const type = (text: string) => userEvent.type(screen.getByTestId('automations-editor-name'), text);
/** What the agent should do, the first field of a new automation. */
const request = () => screen.getByPlaceholderText('What should the agent do?');

it('Cancel closes an unchanged editor at once, back to the run it was opened from', async () => {
  open([NOTIFY]);
  useAutomationsNav.setState({ detailsAutomationId: 'auto-1', selectedRunId: 'run-1' });
  // Typing and undoing it leaves nothing to lose.
  await type('!{Backspace}');
  await click('automations-editor-cancel');
  expect(requestConfirm).not.toHaveBeenCalled();
  expect(nav()).toMatchObject({ editorTarget: null, detailsAutomationId: 'auto-1', selectedRunId: 'run-1' });
});

const reopen = () => act(() => vi.mocked(mfToast.info).mock.lastCall![1]!.action!.onClick());

it.each([
  ['a renamed automation', () => type('!'), () => expect(screen.getByTestId('automations-editor-name'))],
  [
    'another project',
    () => click('automations-editor-project-alpha'),
    () => expect(screen.getByTestId('automations-editor-project')),
  ],
])('Cancel closes at once, and Reopen brings back %s', async (_name, change, field) => {
  open([NOTIFY]);
  await change();
  const typed = screen.getByTestId('automations-editor').outerHTML;
  await click('automations-editor-cancel');
  expect(nav().editorTarget).toBeNull();
  expect(vi.mocked(mfToast.info).mock.lastCall![0]).toBe('“Daily standup” wasn’t saved');

  reopen();
  field().toBeInTheDocument();
  const stable = (html: string) => html.replace(/«[^»]*»|_r_\w+_|radix-[^"]*/g, '');
  expect(stable(screen.getByTestId('automations-editor').outerHTML)).toBe(stable(typed));
  expect(nav().editorDirty).toBe(true);
});

it('a new draft starts over, and Reopen swaps it for the one it replaced', async () => {
  open();
  await userEvent.type(request(), 'Half done');
  act(() => nav().openEditor({ mode: 'new' }));
  await waitFor(() => expect(request()).toHaveValue(''));
  expect(nav().editorDirty).toBe(false);
  reopen();
  expect(request()).toHaveValue('Half done');
});

it('changes survive a visit to another view, and still count as unsaved', async () => {
  open([NOTIFY]);
  await type('!');
  cleanup();
  render(<AutomationEditor />);
  expect(screen.getByTestId('automations-editor-name')).toHaveValue('Daily standup!');

  cleanup();
  act(() => nav().openDetails('auto-1'));
  expect(nav()).toMatchObject({ editorTarget: null, parkedEditor: null });
  reopen();
  render(<AutomationEditor />);
  expect(screen.getByTestId('automations-editor-name')).toHaveValue('Daily standup!');
});

/** Remounts the editor for each worker, as the window does. */
function Window() {
  const [workerId, setWorkerId] = useState(() => getActiveDaemon().id);
  useEffect(() => subscribeActiveDaemon((target) => setWorkerId(target.id)), []);
  return <AutomationEditor key={workerId} />;
}

function openInWindow() {
  open([NOTIFY]);
  cleanup();
  render(<Window />);
}

const switchTo = (id: string) =>
  act(() => {
    setActiveDaemon({ ...buildLocalTarget(1), id });
    resetDaemonScopedStores();
  });

it('unsaved changes wait for their worker and never show on another one', async () => {
  openInWindow();
  await type('!');
  switchTo('studio');
  expect(screen.queryByTestId('automations-editor')).toBeNull();
  expect(nav()).toMatchObject({ editorTarget: null, editorDirty: false });

  switchTo('local');
  expect(screen.getByTestId('automations-editor-name')).toHaveValue('Daily standup!');
  expect(nav().editorDirty).toBe(true);
  expect(requestConfirm).not.toHaveBeenCalled();
});

it('a save that ends after a switch closes only its own draft', async () => {
  openInWindow();
  const { gateway, libraries } = useAutomationsStore.getState();
  let stored = (_automation: AutomationSummary) => {};
  const updateAutomation = () => new Promise<AutomationSummary>((resolve) => (stored = resolve));
  useAutomationsStore.setState({ gateway: { ...gateway, updateAutomation } });
  await type('!');
  await click('automations-editor-save');
  switchTo('studio');
  act(() => nav().openEditor({ mode: 'new' }));
  await userEvent.type(request(), 'Weekly digest');
  await act(async () => stored(libraries.all!.definitions[0]!));
  expect(request()).toHaveValue('Weekly digest');

  switchTo('local');
  expect(nav().editorTarget).toBeNull();
});

it('what was typed during a save waits for its worker when the save ends after a switch', async () => {
  openInWindow();
  const { gateway, libraries } = useAutomationsStore.getState();
  let stored = (_automation: AutomationSummary) => {};
  const updateAutomation = () => new Promise<AutomationSummary>((resolve) => (stored = resolve));
  useAutomationsStore.setState({ gateway: { ...gateway, updateAutomation } });
  await type('!');
  await click('automations-editor-save');
  await type('?');
  switchTo('studio');
  await act(async () => stored(libraries.all!.definitions[0]!));

  switchTo('local');
  expect(screen.getByTestId('automations-editor-name')).toHaveValue('Daily standup!?');
});

it('removes a branch at once, and Undo puts it back among what was edited since', async () => {
  const say = (id: string): AutomationStep => ({ id, kind: 'notify', message: [id] });
  const parallel: AutomationStep = { id: 'p1', kind: 'parallel', branches: [[say('a')], [say('b')], [say('c')]] };
  const sent = open([{ id: 'r1', kind: 'retry', maxAttempts: 3, steps: [parallel] }]);
  await click('automations-step-setup-r1');
  await click('automations-step-setup-p1');
  await click('automations-parallel-branch-remove-p1-1');
  expect(requestConfirm).not.toHaveBeenCalled();
  expect(screen.queryByTestId('automations-step-b')).toBeNull();
  const [title, options] = vi.mocked(mfToast.success).mock.lastCall!;
  expect(title).toBe('Removed “Branch 2”');

  await type('!');
  act(() => options!.action!.onClick());
  await click('automations-editor-save');
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({ name: 'Daily standup!', definition: { steps: [{ steps: [parallel] }] } });
});
