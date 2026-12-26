/** The editor shell, driven through the nav and data stores and judged by what it sends to the gateway. */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

import { requestConfirm } from '@/lib/confirm-bridge';

import type { AutomationStep } from '../../contract';

import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { AutomationEditor } from '../AutomationEditor';
import { click } from './recipe-harness';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: vi.fn() }));
const active = vi.hoisted(() => ({ projectId: undefined as string | undefined }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => active }));
vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import { CATALOG, open } from './editor-harness';
const NOTIFY: AutomationStep = { id: 'n1', kind: 'notify', message: ['hi'] };
beforeEach(() => {
  vi.mocked(requestConfirm).mockReset();
  useAutomationsNav.setState({ detailsAutomationId: null, selectedRunId: null, editorDirty: false });
  useAutomationsStore.setState({ catalog: CATALOG, scopeProjectId: null });
});

const nav = () => useAutomationsNav.getState();
const type = (text: string) => userEvent.type(screen.getByTestId('automations-editor-name'), text);

it('Cancel closes an unchanged editor at once, back to the run it was opened from', async () => {
  open([NOTIFY]);
  useAutomationsNav.setState({ detailsAutomationId: 'auto-1', selectedRunId: 'run-1' });
  // Typing and undoing it leaves nothing to lose.
  await type('!{Backspace}');
  await click('automations-editor-cancel');
  expect(requestConfirm).not.toHaveBeenCalled();
  expect(nav()).toMatchObject({ editorTarget: null, detailsAutomationId: 'auto-1', selectedRunId: 'run-1' });
});

it.each([
  ['a renamed automation', () => type('!')],
  ['another project', () => click('automations-editor-project-alpha')],
])('Cancel asks before it drops %s, and keeps the draft when told to', async (_name, change) => {
  open([NOTIFY]);
  vi.mocked(requestConfirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await change();
  await click('automations-editor-cancel');
  expect(requestConfirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Discard changes?' }));
  expect(nav().editorTarget).not.toBeNull();

  await click('automations-editor-cancel');
  await waitFor(() => expect(nav().editorTarget).toBeNull());
});

it('opening another automation or a new draft asks too, and a new draft starts empty', async () => {
  open();
  vi.mocked(requestConfirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await type('Half done');
  act(() => nav().openDetails('auto-1'));
  await waitFor(() => expect(requestConfirm).toHaveBeenCalledOnce());
  expect(screen.getByTestId('automations-editor-name')).toHaveValue('Half done');

  act(() => nav().openEditor({ mode: 'new' }));
  await waitFor(() => expect(screen.getByTestId('automations-editor-name')).toHaveValue(''));
  expect(nav().editorDirty).toBe(false);
});

it('changes survive a visit to another view, and still count as unsaved', async () => {
  open([NOTIFY]);
  vi.mocked(requestConfirm).mockResolvedValueOnce(true);
  await type('!');
  cleanup();
  render(<AutomationEditor />);
  expect(screen.getByTestId('automations-editor-name')).toHaveValue('Daily standup!');

  cleanup();
  act(() => nav().openDetails('auto-1'));
  await waitFor(() => expect(nav().editorTarget).toBeNull());
  expect(requestConfirm).toHaveBeenCalledOnce();
  expect(nav().parkedEditor).toBeNull();
});
