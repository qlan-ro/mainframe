/** The question a run stops at: what can be answered or skipped, and what is sent. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { AutomationFormField, AutomationInteractionSummary } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { dropAnswers } from '../../data/kept-answers';
import { useAutomationsStore } from '../../data/use-automations-store';
import { RunStepRow } from '../RunStepRow';

const LINK: AutomationFormField[] = [
  { key: 'action', type: 'choice', label: 'Action', options: ['link existing', 'skip'], required: true },
  { key: 'adoId', type: 'text', label: 'ADO item ID', showWhen: { key: 'action', equals: 'link existing' } },
  { key: 'tags', type: 'multi', label: 'Tags', options: ['urgent', 'blocked'] },
];
const NOTES: AutomationFormField = { key: 'notes', type: 'textarea', label: 'Notes' };

function ask(fields: AutomationFormField[], respondInteraction = vi.fn(async () => {})) {
  const interaction: AutomationInteractionSummary = {
    id: 'ix-1',
    runId: 'run-1',
    stepRef: 's1',
    title: 'Link an ADO item?',
    fields,
    status: 'pending',
    createdAt: 1,
    resolvedAt: null,
  };
  useAutomationsStore.setState({ gateway: createFakeGateway({ respondInteraction }), interactions: [interaction] });
  const onInteractionSubmitted = vi.fn();
  const entry = { stepRef: 's1', stepId: 's1', kind: 'ask_me', status: 'waiting', interactionId: 'ix-1' } as const;
  const { unmount } = render(
    <RunStepRow
      node={{ type: 'step', ref: 's1', entry, step: null }}
      context={{ catalog: [], interactions: [interaction], onInteractionSubmitted, onOpenChat: vi.fn() }}
    />,
  );
  return { respondInteraction, onInteractionSubmitted, unmount };
}

const resetAnswers = () => dropAnswers(() => true);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => userEvent.click(button(name));

it('a required choice holds Next back, and only the answers on screen are sent', async () => {
  const { respondInteraction, onInteractionSubmitted } = ask(LINK);
  expect(screen.getByRole('img', { name: 'Question' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Link an ADO item?' })).toBeInTheDocument();
  expect(button('Next')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('radio', { name: 'link existing' }));
  await press('Next');
  await userEvent.type(screen.getByRole('textbox', { name: 'ADO item ID' }), '42');
  await press('Back');
  await userEvent.click(screen.getByRole('radio', { name: 'skip' }));
  await press('Next');
  for (const tag of ['blocked', 'urgent', 'blocked'])
    await userEvent.click(screen.getByRole('checkbox', { name: tag }));
  await press('Submit');

  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { action: 'skip', tags: ['urgent'] });
  expect(useAutomationsStore.getState().interactions).toEqual([]);
  expect(onInteractionSubmitted).toHaveBeenCalledOnce();
});

it('chooses with the number keys, in a group named by its field', async () => {
  ask(LINK);
  const action = within(screen.getByRole('group', { name: 'Action' }));
  action.getByRole('radio', { name: 'link existing' }).focus();
  await userEvent.keyboard('2');
  expect(action.getByRole('radio', { name: 'skip' })).toBeChecked();
});

it.each([
  ['0', 0],
  ['-7.5', -7.5],
])('sends %s as a number and leaves numeric text alone', async (entry, expected) => {
  resetAnswers();
  const { respondInteraction } = ask([
    { key: 'amount', type: 'number', label: 'Amount', required: true },
    { key: 'code', type: 'text', label: 'Code' },
  ]);
  const amount = screen.getByRole('spinbutton', { name: 'Amount' });
  await userEvent.type(amount, entry);
  expect(amount).toBeValid();
  await press('Next');
  await userEvent.type(screen.getByRole('textbox', { name: 'Code' }), '007');
  await press('Submit');
  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { amount: expected, code: '007' });
});

it('shows a follow-up for the number the worker receives', async () => {
  resetAnswers();
  const { respondInteraction } = ask([
    { key: 'amount', type: 'number', label: 'Amount' },
    { key: 'note', type: 'text', label: 'Reason', required: true, showWhen: { key: 'amount', equals: '1' } },
  ]);
  await userEvent.type(screen.getByRole('spinbutton', { name: 'Amount' }), '1.0');
  await press('Next');
  await userEvent.type(screen.getByRole('textbox', { name: 'Reason' }), 'Solo');
  await press('Submit');
  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { amount: 1, note: 'Solo' });
});

it('sends a long text with its line breaks', async () => {
  const { respondInteraction } = ask([NOTES]);
  expect(button('Submit')).toBeDisabled();
  await userEvent.type(screen.getByRole('textbox', { name: 'Notes' }), 'First{Enter}Second');
  await press('Submit');
  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { notes: 'First\nSecond' });
});

it.each<[string, AutomationFormField]>([
  ['number', { ...NOTES, type: 'number' }],
  ['long text', NOTES],
  ['short text', { ...NOTES, type: 'text' }],
  ['choice', { ...NOTES, type: 'choice', options: ['yes', 'no'] }],
])('an optional %s can be skipped, which drops what was entered in it', async (_name, field) => {
  const { respondInteraction } = ask([field, { ...NOTES, key: 'more', label: 'More' }]);
  if (field.type === 'choice') await userEvent.click(screen.getByRole('radio', { name: 'yes' }));
  else if (field.type === 'number') await userEvent.type(screen.getByRole('spinbutton', { name: 'Notes' }), '12');
  else await userEvent.type(screen.getByRole('textbox', { name: 'Notes' }), 'never mind');
  await press('Skip');
  await userEvent.type(await screen.findByRole('textbox', { name: 'More' }), 'done');
  await press('Submit');
  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { more: 'done' });
});

it('a skipped field that was hidden and shown again waits for an answer or a skip', async () => {
  ask(LINK);
  await userEvent.click(screen.getByRole('radio', { name: 'link existing' }));
  await press('Next');
  await press('Skip');
  await press('Back');
  await press('Back');
  await userEvent.click(screen.getByRole('radio', { name: 'skip' }));
  await userEvent.click(screen.getByRole('radio', { name: 'link existing' }));
  await press('Next');
  expect(screen.getByRole('textbox', { name: 'ADO item ID' })).toBeVisible();
  expect(button('Next')).toBeDisabled();
  await userEvent.type(screen.getByRole('textbox', { name: 'ADO item ID' }), '42');
  await press('Next');
  expect(screen.getByRole('checkbox', { name: 'urgent' })).toBeVisible();
});

it('keeps a skipped field skipped after a look at another run', async () => {
  resetAnswers();
  const fields = [NOTES, { ...NOTES, key: 'more', label: 'More' }];
  const first = ask(fields);
  await press('Skip');
  first.unmount();
  const { respondInteraction } = ask(fields);
  await press('Back');
  expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('');
  await press('Next');
  await userEvent.type(screen.getByRole('textbox', { name: 'More' }), 'done');
  await press('Submit');
  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { more: 'done' });
});

it('lets a field skipped before a look at another run be answered, and then waits once it is emptied', async () => {
  resetAnswers();
  const fields = [
    { ...NOTES, type: 'text' as const },
    { ...NOTES, key: 'more', label: 'More' },
  ];
  const first = ask(fields);
  await press('Skip');
  first.unmount();
  const { respondInteraction } = ask(fields);
  await press('Back');
  const notes = screen.getByRole('textbox', { name: 'Notes' });
  await userEvent.type(notes, 'hi');
  await userEvent.clear(notes);
  expect(button('Next')).toBeDisabled();
  await userEvent.type(notes, 'hello');
  await press('Next');
  await press('Skip');
  await vi.waitFor(() => expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { notes: 'hello' }));
});

it('skipping the last optional field sends the rest', async () => {
  const { respondInteraction } = ask([NOTES]);
  await press('Skip');
  await vi.waitFor(() => expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', {}));
});

it('says why the answer was not sent, and sends it again', async () => {
  const respond = vi.fn(async () => {});
  respond.mockRejectedValueOnce(new Error('This run already ended.'));
  ask([NOTES], respond);
  await userEvent.type(screen.getByRole('textbox', { name: 'Notes' }), 'hi');
  await press('Submit');
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t send your answer. This run already ended.');
  await press('Submit');
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(2));
});

it('a question without fields only needs a go-ahead', async () => {
  const { respondInteraction } = ask([]);
  await press('Continue');
  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', {});
});
