import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { AutomationEditor } from '../AutomationEditor';
import { CATALOG, open } from './editor-harness';
import { click } from './recipe-harness';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: vi.fn() }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));

const name = () => screen.getByTestId('automations-editor-name');
const save = () => click('automations-editor-save');

beforeEach(() => {
  useAutomationsNav.getState().closeEditor();
  useAutomationsStore.setState({ catalog: CATALOG });
});

async function conflict() {
  open([{ id: 'notice', kind: 'notify', message: ['Hello'] }]);
  const { gateway, libraries, patchDefinition } = useAutomationsStore.getState();
  const original = libraries.all!.definitions[0]!;
  let latest = { ...original, name: 'Saved elsewhere', updatedAt: 12 };
  act(() =>
    useAutomationsStore.setState({
      gateway: {
        ...gateway,
        getAutomation: async () => latest,
        updateAutomation: async (_, input) => {
          if (input.expectedUpdatedAt !== latest.updatedAt) throw new ApiRequestError('Changed', [], 409);
          latest = { ...latest, name: input.name, updatedAt: latest.updatedAt + 1 };
          return latest;
        },
      },
    }),
  );
  fireEvent.change(name(), { target: { value: 'My draft' } });
  act(() => patchDefinition(latest));
  cleanup();
  render(<AutomationEditor />);
  await save();
  await screen.findByText('Saved elsewhere');
  expect(name()).toHaveValue('My draft');
  expect(screen.getByRole('button', { name: 'Keep editing mine' })).toBeVisible();
  return {
    saved: () => latest.name,
    change: () => {
      latest = { ...latest, name: 'Another save', updatedAt: 13 };
    },
  };
}

it('keeps the opened version through a refresh and navigation, then checks the reviewed version again', async () => {
  const worker = await conflict();
  worker.change();
  fireEvent.click(screen.getByText('Keep editing mine'));
  expect(worker.saved()).toBe('Another save');
  await save();
  expect(await screen.findByText('Another save')).toBeVisible();
  fireEvent.click(screen.getByText('Keep editing mine'));
  await save();
  expect(worker.saved()).toBe('My draft');
});

it('can load the saved version without writing the draft', async () => {
  const worker = await conflict();
  fireEvent.click(screen.getByText('Discard mine'));
  expect(name()).toHaveValue('Saved elsewhere');
  expect(useAutomationsNav.getState().editorDirty).toBe(false);
  expect(worker.saved()).toBe('Saved elsewhere');
});

it('shows a conflict that arrived while away and resets open controls when discarding', async () => {
  open([{ id: 'timer', kind: 'wait', seconds: 3600 }]);
  const { gateway, libraries } = useAutomationsStore.getState();
  const original = libraries.all!.definitions[0]!;
  let refuse!: () => void;
  act(() =>
    useAutomationsStore.setState({
      gateway: {
        ...gateway,
        updateAutomation: () =>
          new Promise((_, reject) => {
            refuse = () => reject(new ApiRequestError('Changed', [], 409));
          }),
        getAutomation: async () => ({
          ...original,
          updatedAt: 12,
          name: 'Short wait',
          enabled: false,
          definition: { triggers: [], steps: [{ id: 'timer', kind: 'wait', seconds: 15 }] },
        }),
      },
    }),
  );
  fireEvent.change(name(), { target: { value: 'Long wait' } });
  await save();
  cleanup();
  await act(async () => refuse());
  render(<AutomationEditor />);
  expect(screen.getByText('Short wait')).toBeVisible();
  expect(screen.getByText('Off')).toBeVisible();
  await click('automations-editor-settings');
  expect(screen.getByText(/"seconds": 15/)).toBeVisible();
  await click('automations-step-setup-timer');
  expect(screen.getByLabelText('Wait for')).toHaveValue(1);
  fireEvent.click(screen.getByText('Discard mine'));
  if (!screen.queryByLabelText('Wait for')) await click('automations-step-setup-timer');
  expect(screen.getByLabelText('Wait for')).toHaveValue(15);
});
