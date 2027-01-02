/** AskMeConfig — the ask_me pane: the question's title and its form-field builder. */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AskMeStep, AutomationFormField } from '../../contract';
import { AskMeConfig } from '../AskMeConfig';
import { perform, type Edit } from './row-edits';

const MOOD: AutomationFormField = { key: 'mood', type: 'text', label: 'Mood' };
const SLEEP: AutomationFormField = { key: 'sleep', type: 'number', label: 'Sleep' };
const CHOICE: AutomationFormField = { key: 'mood', type: 'choice', label: 'Mood', options: ['Great', 'OK'] };

function step(fields: AutomationFormField[]): AskMeStep {
  return { id: 'a', kind: 'ask_me', title: 'Health check-in', fields };
}

it.each<[string, AutomationFormField[], Edit[], Partial<AskMeStep>]>([
  ['edits the title', [], [{ into: 'title', type: '!' }], { title: 'Health check-in!' }],
  [
    'adds a text field',
    [MOOD],
    ['add'],
    { fields: [MOOD, { key: 'field_2', label: '', type: 'text', required: false }] },
  ],
  [
    'gives a new field a key no other field has',
    [MOOD, { ...SLEEP, key: 'field_3' }],
    ['add'],
    { fields: [MOOD, { ...SLEEP, key: 'field_3' }, { key: 'field_4', label: '', type: 'text', required: false }] },
  ],
  [
    'edits a label',
    [SLEEP, MOOD],
    [{ into: 'field-1-label', type: '!' }],
    { fields: [SLEEP, { ...MOOD, label: 'Mood!' }] },
  ],
  ['marks a field required', [MOOD], ['field-0-required'], { fields: [{ ...MOOD, required: true }] }],
  ['removes a field', [MOOD, SLEEP], ['field-0-remove'], { fields: [SLEEP] }],
  [
    'removes a field with the conditions on it, and keeps the other conditions',
    [
      CHOICE,
      SLEEP,
      { ...MOOD, key: 'reason', showWhen: { key: 'mood', equals: 'OK' } },
      { ...MOOD, key: 'note', showWhen: { key: 'sleep', equals: '4' } },
    ],
    ['field-0-remove'],
    {
      fields: [
        SLEEP,
        { ...MOOD, key: 'reason', showWhen: undefined },
        { ...MOOD, key: 'note', showWhen: { key: 'sleep', equals: '4' } },
      ],
    },
  ],
  [
    'seeds options for a choice',
    [MOOD],
    ['field-0-type', 'field-0-type-option-choice'],
    { fields: [{ ...MOOD, type: 'choice', options: [] }] },
  ],
  [
    'keeps options between choice and multi',
    [CHOICE],
    ['field-0-type', 'field-0-type-option-multi'],
    { fields: [{ ...CHOICE, type: 'multi' }] },
  ],
  [
    'drops options for text',
    [CHOICE],
    ['field-0-type', 'field-0-type-option-text'],
    { fields: [{ ...MOOD, options: undefined }] },
  ],
  [
    'adds an option',
    [CHOICE],
    [{ into: 'field-0-options-input', type: ' Bad {Enter}' }],
    { fields: [{ ...CHOICE, options: ['Great', 'OK', 'Bad'] }] },
  ],
  ['removes an option', [CHOICE], ['field-0-options-remove-0'], { fields: [{ ...CHOICE, options: ['OK'] }] }],
  [
    'makes a field conditional on another',
    [MOOD, SLEEP],
    ['field-0-add-showwhen'],
    { fields: [{ ...MOOD, showWhen: { key: 'sleep', equals: '' } }, SLEEP] },
  ],
  [
    'edits the value a condition compares against',
    [MOOD, { ...SLEEP, showWhen: { key: 'mood', equals: 'O' } }],
    [{ into: 'field-1-showwhen-equals', type: 'K' }],
    { fields: [MOOD, { ...SLEEP, showWhen: { key: 'mood', equals: 'OK' } }] },
  ],
  [
    'repoints a condition, keeping its value',
    [MOOD, { ...MOOD, key: 'other' }, { ...SLEEP, showWhen: { key: 'mood', equals: 'OK' } }],
    ['field-2-showwhen-key', 'field-2-showwhen-key-option-other'],
    { fields: [MOOD, { ...MOOD, key: 'other' }, { ...SLEEP, showWhen: { key: 'other', equals: 'OK' } }] },
  ],
  [
    'removes a condition',
    [MOOD, { ...SLEEP, showWhen: { key: 'mood', equals: 'OK' } }],
    ['field-1-showwhen-remove'],
    { fields: [MOOD, { ...SLEEP, showWhen: undefined }] },
  ],
])('%s', async (_name, fields, edits, patch) => {
  const onChange = vi.fn();
  render(<AskMeConfig step={step(fields)} onChange={onChange} testId="cfg" />);
  await perform(userEvent.setup(), edits);
  expect(onChange).toHaveBeenLastCalledWith({ ...step(fields), ...patch });
});

it('offers an options editor for choice and multi fields only', () => {
  const types = ['text', 'number', 'choice', 'multi', 'textarea'] as const;
  render(
    <AskMeConfig
      step={step(types.map((type) => ({ key: type, type, label: type })))}
      onChange={vi.fn()}
      testId="cfg"
    />,
  );
  const editors = screen.getAllByTestId(/-options-input$/).map((input) => input.dataset.testid);
  expect(editors).toEqual(['cfg-field-2-options-input', 'cfg-field-3-options-input']);
});
