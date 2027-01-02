/** A save the worker takes its time over: what is typed meanwhile is kept, wherever the person went. */
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import type { AutomationCreateInput, AutomationStep, AutomationSummary } from '../../contract';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { AutomationEditor } from '../AutomationEditor';
import { CATALOG, open } from './editor-harness';
import { click } from './recipe-harness';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: vi.fn() }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));

const NOTIFY: AutomationStep = { id: 'n1', kind: 'notify', message: ['hi'] };
const HOOK = { id: 'hook', kind: 'webhook' } as unknown as AutomationCreateInput['definition']['triggers'][number];
const DIGEST = { name: '', scope: 'global' as const, definition: { triggers: [HOOK], steps: [NOTIFY] } };
const nav = () => useAutomationsNav.getState();
const field = (name: string) => screen.getByTestId(`automations-editor-${name}`);
/** Writes on in the notification of a new automation, which shows no name or description. */
async function write(text: string) {
  if (!screen.queryByTestId('automations-step-config-n1-message')) await click('automations-step-setup-n1');
  await userEvent.type(screen.getByTestId('automations-step-config-n1-message'), text);
}
const saves: { id?: string; input: AutomationCreateInput; answer: () => Promise<void>; fail: () => Promise<void> }[] =
  [];

beforeEach(() => {
  saves.length = 0;
  toast.dismiss();
  nav().closeEditor();
  useAutomationsNav.setState({ detailsAutomationId: null, selectedRunId: null, webhooksToConnect: {} });
  useAutomationsStore.setState({ catalog: CATALOG, scopeProjectId: null });
});

/** Opens the editor over a worker that answers a save only when told to. */
function openSlow(steps?: AutomationStep[]) {
  open(steps);
  const slow = (id: string | undefined, input: AutomationCreateInput) =>
    new Promise<AutomationSummary>((resolve, reject) => {
      const stored = { ...input, id: id ?? 'made', enabled: true, createdAt: 0, updatedAt: 42 } as AutomationSummary;
      const fail = () => act(async () => reject(new Error('The disk is full')));
      saves.push({ id, input, answer: () => act(async () => resolve(stored)), fail });
    });
  const { gateway } = useAutomationsStore.getState();
  useAutomationsStore.setState({
    gateway: { ...gateway, createAutomation: (input) => slow(undefined, input), updateAutomation: slow },
  });
}

it('stays open with what was typed during the save, and closes once that is saved too', async () => {
  openSlow([NOTIFY]);
  await userEvent.type(field('name'), '!');
  await click('automations-editor-save');
  await userEvent.type(field('description'), 'Every morning');
  await saves[0]!.answer();

  expect(field('description')).toHaveValue('Every morning');
  expect(field('description')).toHaveFocus();
  expect(nav().editorDirty).toBe(true);
  await click('automations-editor-save');
  expect(saves[1]!.input).toMatchObject({
    name: 'Daily standup!',
    description: 'Every morning',
    expectedUpdatedAt: 42,
  });
  await saves[1]!.answer();
  expect(screen.queryByTestId('automations-editor')).toBeNull();
});

it('saves a new automation once: what follows changes the one that was made', async () => {
  openSlow();
  nav().closeEditor();
  cleanup();
  act(() => nav().openEditor({ mode: 'new', draft: DIGEST }));
  render(<AutomationEditor />);
  await click('automations-editor-save');
  await write(' all');
  await saves[0]!.answer();
  expect(screen.getByTestId('automations-step-config-n1-message')).toHaveValue('hi all');
  expect(field('name')).toHaveValue('hi');

  await click('automations-editor-save');
  expect(saves.map(({ id }) => id)).toEqual([undefined, 'made']);
  await saves[1]!.answer();
  expect(nav()).toMatchObject({
    editorTarget: null,
    detailsAutomationId: 'made',
    webhooksToConnect: { made: ['hook'] },
  });
});

it('keeps what was typed before a visit to another view, and closes the editor that has nothing newer', async () => {
  openSlow([NOTIFY]);
  await userEvent.type(field('name'), '!');
  await click('automations-editor-save');
  await userEvent.type(field('name'), '?');
  cleanup();
  await saves[0]!.answer();
  render(<AutomationEditor />);
  expect(field('name')).toHaveValue('Daily standup!?');

  await click('automations-editor-save');
  cleanup();
  await saves[1]!.answer();
  expect(nav().editorTarget).toBeNull();
});

it('makes a new automation once when the person leaves during the save and comes back to Create', async () => {
  openSlow();
  nav().closeEditor();
  cleanup();
  act(() => nav().openEditor({ mode: 'new', draft: DIGEST }));
  render(<AutomationEditor />);
  await write(' all');
  await click('automations-editor-save');
  cleanup();
  render(<AutomationEditor />);
  await click('automations-editor-save');
  expect(saves).toHaveLength(1);
  await write(' of you');
  await saves[0]!.answer();

  await click('automations-editor-save');
  expect(saves.map(({ id }) => id)).toEqual([undefined, 'made']);
});

it('leaves another editor opened during the save alone', async () => {
  openSlow([NOTIFY]);
  await userEvent.type(field('name'), '!');
  await click('automations-editor-save');
  await act(async () => nav().openEditor({ mode: 'new' }));
  const request = screen.getByPlaceholderText('What should the agent do?');
  await userEvent.type(request, 'Weekly digest');
  await saves[0]!.answer();
  expect(request).toHaveValue('Weekly digest');
});

it.each([
  ['nothing when it was stored', '', 'answer', false],
  ['that later changes weren’t saved', '?', 'answer', true],
  ['that it wasn’t saved when that failed', '', 'fail', true],
] as const)('says of an editor left during its save %s', async (_, typed, end, noticed) => {
  render(<Toaster />);
  openSlow([NOTIFY]);
  await userEvent.type(field('name'), '!');
  await click('automations-editor-save');
  if (typed) await userEvent.type(field('name'), typed);
  act(() => nav().cancelEditor());
  await saves[0]![end]();
  if (!noticed) return expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull();
  await userEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
  cleanup();
  render(<AutomationEditor />);
  expect(screen.getByTestId<HTMLInputElement>('automations-editor-name').value.endsWith(`!${typed}`)).toBe(true);
});
