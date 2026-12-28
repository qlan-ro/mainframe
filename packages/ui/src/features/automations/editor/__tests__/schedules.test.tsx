/** What the editor says about when a schedule runs next, and what it holds a save back for. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AutomationStep, AutomationTrigger, SchedulePattern } from '../../contract';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { CATALOG, open } from './editor-harness';
import { click } from './recipe-harness';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: vi.fn() }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));

const NOTIFY: AutomationStep = { id: 'n1', kind: 'notify', message: ['hi'] };
const schedule = (pattern: SchedulePattern): AutomationTrigger => ({
  id: 't1',
  kind: 'schedule',
  schedule: pattern,
  onMissed: 'skip',
});
// The fake gateway knows no next run for a moment in 2000.
const RAN = schedule({ type: 'once', at: '2000-01-01T09:00' });
const save = () => screen.getByTestId('automations-editor-save');
const row = () => screen.getByTestId('automations-trigger-t1');

beforeEach(() => {
  useAutomationsNav.setState({ detailsAutomationId: null, selectedRunId: null, editorDirty: false });
  useAutomationsStore.setState({ catalog: CATALOG, scopeProjectId: null });
});

it('an automation whose one-off has run can still be renamed', async () => {
  const sent = open([NOTIFY], { triggers: [RAN] });
  expect(await screen.findByText('This time has passed.')).toBeInTheDocument();
  await userEvent.type(screen.getByTestId('automations-editor-name'), '!');
  expect(save()).not.toHaveAttribute('aria-disabled');
  await userEvent.click(save());
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({ name: 'Daily standup!', definition: { triggers: [RAN] } });
});

it('another past date is refused, on the date itself', async () => {
  open([NOTIFY], { triggers: [RAN] });
  await click('automations-trigger-t1-toggle');
  const date = screen.getByLabelText('Date and time');
  expect(date).toBeValid();
  fireEvent.change(date, { target: { value: '2000-01-02T09:00' } });
  await waitFor(() => expect(date).toBeInvalid());
  expect(date).toHaveAccessibleDescription('This time has passed. Pick a future date and time.');
  expect(save()).toHaveAttribute('aria-disabled', 'true');
});

it.each<[string, SchedulePattern, boolean]>([
  ['every few hours, with the run after it', { type: 'every_n_hours', n: 4 }, true],
  ['every day, once', { type: 'daily', at: '09:00' }, false],
])('says when it runs next: %s', async (_name, pattern, both) => {
  open([NOTIFY], { triggers: [schedule(pattern)] });
  const next = new Date();
  next.setHours(23, 58, 0, 0);
  const later = next.getTime() + 4 * 3_600_000;
  const previewSchedule = async () => ({ nextRuns: [next.getTime(), later] });
  useAutomationsStore.setState((s) => ({ gateway: { ...s.gateway, previewSchedule } }));
  const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  await waitFor(() => expect(row()).toHaveTextContent(`Next run today at ${clock(next.getTime())}`));
  expect(row().textContent!.includes(`, then ${clock(later)}`)).toBe(both);
});

it('a check that fails says so and leaves the save to the daemon', async () => {
  open([NOTIFY], { triggers: [schedule({ type: 'daily', at: '09:00' })] });
  const previewSchedule = async () => {
    throw new Error('down');
  };
  useAutomationsStore.setState((s) => ({ gateway: { ...s.gateway, previewSchedule } }));
  expect(await screen.findByText('Couldn’t check the next run.')).toBeInTheDocument();
  expect(save()).not.toHaveAttribute('aria-disabled');
});
