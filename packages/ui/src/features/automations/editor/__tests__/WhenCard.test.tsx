/** The "When" section: the trigger list, its add menu and each trigger kind's own row. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AutomationSummary, AutomationTrigger } from '../../contract';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { WhenCard } from '../WhenCard';

const automation = (id: string, name: string, triggers: AutomationTrigger[] = []): AutomationSummary => ({
  id,
  name,
  scope: 'project',
  projectId: 'proj-1',
  enabled: true,
  definition: { triggers, steps: [] },
  createdAt: 1,
  updatedAt: 1,
});
const HOOK: AutomationTrigger = { id: 't2', kind: 'webhook', hookId: 'abc' };

/** Renders the section the way the editor holds it, and returns the triggers as they now stand. */
function setup(initial: AutomationTrigger[], automationId?: string) {
  let current = initial;
  function Host() {
    const [triggers, setTriggers] = useState(initial);
    return (
      <WhenCard
        triggers={triggers}
        onChange={(next) => {
          current = next;
          setTriggers(next);
        }}
        automationId={automationId}
        issues={[]}
      />
    );
  }
  render(<Host />, { wrapper: TooltipProvider });
  return () => current;
}

const click = (id: string) => userEvent.click(screen.getByTestId(`automations-${id}`));
async function openOptions(id: string) {
  await click(id);
  return screen.getAllByRole('option').map((option) => option.textContent);
}

beforeEach(() => {
  const definitions = [automation('auto-1', 'Nightly digest', [HOOK]), automation('auto-2', 'Triage')];
  const gateway = createFakeGateway({ getAutomation: async () => definitions[0]! });
  useAutomationsStore.setState({
    gateway,
    // The open editor's project. Nothing loads a list for one project alone.
    scopeProjectId: 'proj-1',
    libraries: { all: { ...EMPTY_LIBRARY, definitions } },
  });
});

it('adds a schedule, an event or a webhook, and nothing else', async () => {
  const triggers = setup([]);
  expect(screen.getByText(/run it by hand/)).toBeInTheDocument();
  await click('when-add');
  expect(screen.getAllByRole('menuitem').map((item) => item.dataset.testid)).toEqual([
    'automations-when-add-schedule',
    'automations-when-add-weekdays',
    'automations-when-add-weekly',
    'automations-when-add-4',
    'automations-when-add-once',
    'automations-when-add-session.finished',
    'automations-when-add-automation.finished',
    'automations-when-add-automation.failed',
    'automations-when-add-webhook',
  ]);

  await click('when-add-schedule');
  await click('when-add');
  await click('when-add-webhook');
  const added = { id: expect.any(String) };
  expect(triggers()).toEqual([
    { ...added, kind: 'schedule', schedule: { type: 'daily', at: '09:00' }, onMissed: 'run_once' },
    { ...added, kind: 'webhook', hookId: expect.any(String) },
  ]);
  // The daemon registers the hook id verbatim as a URL segment, so it must not be a placeholder or the trigger id.
  const [, hook] = triggers();
  const hookId = hook?.kind === 'webhook' ? hook.hookId : '';
  expect(hookId).toMatch(/^[0-9a-f-]{36}$/);
  expect(hookId).not.toBe(hook!.id);
  expect(screen.queryByText(/run it by hand/)).not.toBeInTheDocument();
});

it("shows each trigger's own editor, and removes only the one asked for", async () => {
  const daily: AutomationTrigger = {
    id: 't1',
    kind: 'schedule',
    schedule: { type: 'daily', at: '09:00' },
    onMissed: 'skip',
  };
  const triggers = setup([daily, HOOK], 'auto-1');
  await click('trigger-t1-toggle');
  await click('trigger-t2-toggle');
  expect(screen.getByTestId('automations-trigger-t1-schedule-frequency')).toBeInTheDocument();
  // Offered only because the owning automation's id reaches the webhook card.
  expect(await screen.findByTestId('automations-trigger-t2-webhook-retry')).toBeEnabled();

  await click('trigger-t1-remove');
  expect(triggers()).toEqual([HOOK]);
});

it('a double click on a bin removes one trigger, and a second separate click the next', () => {
  const triggers = setup([on('session.finished'), HOOK]);
  fireEvent.click(screen.getByTestId('automations-trigger-t1-remove'), { detail: 1 });
  fireEvent.click(screen.getByTestId('automations-trigger-t2-remove'), { detail: 2 });
  expect(triggers()).toEqual([HOOK]);
  fireEvent.click(screen.getByTestId('automations-trigger-t2-remove'), { detail: 1 });
  expect(triggers()).toEqual([]);
});

type Event = Extract<AutomationTrigger, { kind: 'event' }>;
const on = (event: Event['event'], automationId?: string): Event => ({
  id: 't1',
  kind: 'event',
  event,
  ...(automationId && { automationId }),
});

it('offers the three curated events, and every automation as the source of an automation event', async () => {
  setup([on('automation.finished')]);
  await click('trigger-t1-toggle');
  expect(await openOptions('trigger-t1-event-name')).toEqual([
    'A session finishes',
    'Another automation finishes',
    'Another automation fails',
  ]);
  await userEvent.keyboard('{Escape}');
  expect(await openOptions('trigger-t1-event-source')).toEqual(['Any automation', 'Nightly digest', 'Triage']);
});

// The daemon drops a source-filtered binding whose event names no source, so a filter left on a session event never fires.
it.each<[string, Event, string, string, Event, string | undefined]>([
  ['another event', on('session.finished'), 'name', 'automation-failed', on('automation.failed'), 'Any automation'],
  ['a source', on('automation.finished'), 'source', 'auto-2', on('automation.finished', 'auto-2'), 'Triage'],
  ['any source', on('automation.finished', 'auto-1'), 'source', 'any', on('automation.finished'), 'Any automation'],
  [
    'an event that can keep the source, even a deleted one',
    on('automation.finished', 'gone'),
    'name',
    'automation-failed',
    on('automation.failed', 'gone'),
    'Unknown automation (gone)',
  ],
  [
    'an event that cannot have a source',
    on('automation.finished', 'auto-1'),
    'name',
    'session-finished',
    on('session.finished'),
    'Any project',
  ],
])('picking %s', async (_name, from, select, option, saved, source) => {
  const triggers = setup([from]);
  await click('trigger-t1-toggle');
  await click(`trigger-t1-event-${select}`);

  await click(`trigger-t1-event-${select}-option-${option}`);
  expect(triggers()).toEqual([saved]);
  expect(screen.queryByTestId('automations-trigger-t1-event-source')?.textContent).toBe(source);
});

it('names every trigger in the menu under what starts it', async () => {
  setup([]);
  await click('when-add');
  const groups = screen.getAllByRole('group').map((group) => [
    group.getAttribute('aria-label'),
    within(group)
      .getAllByRole('menuitem')
      .map((item) => item.textContent),
  ]);
  expect(groups).toEqual([
    ['On a schedule', ['Every day', 'Weekdays', 'On chosen days', 'Every few hours', 'Once']],
    ['When something happens', ['A session finishes', 'Another automation finishes', 'Another automation fails']],
    ['From another app', ['Webhooka call to its web address']],
  ]);
});

it('keeps an open trigger open when a second one joins it', async () => {
  setup([on('session.finished')]);
  await click('trigger-t1-toggle');
  await click('when-add');
  await click('when-add-webhook');
  expect(screen.getByTestId('automations-trigger-t1-toggle')).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('or')).toBeInTheDocument();
});
