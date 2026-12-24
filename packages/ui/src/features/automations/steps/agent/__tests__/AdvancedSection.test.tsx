/** AdvancedSection — the Agent card's rarely-touched fields, the expected-results builder among them. */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AskAgentStep, AutomationExpectedOutput } from '../../../contract';
import { perform, type Edit } from '../../__tests__/row-edits';
import { AdvancedSection } from '../AdvancedSection';

const SCOPE: AutomationExpectedOutput = { key: 'scope', type: 'text' };
const SIZE: AutomationExpectedOutput = { key: 'size', type: 'choice', options: ['xs', 's'] };

it.each<[string, Partial<AskAgentStep>, Edit[], Partial<AskAgentStep>]>([
  ['adds an attachment', { attachments: ['a.md'] }, ['attachments-add'], { attachments: ['a.md', 'screenshot-1.png'] }],
  ['removes an attachment', { attachments: ['a.md', 'b.png'] }, ['attachments-remove-0'], { attachments: ['b.png'] }],
  ['sets the timeout', {}, [{ into: 'timeout', type: '4' }], { timeoutMinutes: 4 }],
  [
    'clears the timeout',
    { timeoutMinutes: 4 },
    [{ into: 'timeout', type: '{Backspace}' }],
    { timeoutMinutes: undefined },
  ],
  [
    'adds an expected result',
    { expects: [SCOPE] },
    ['expects-add'],
    { expects: [SCOPE, { key: 'result_2', type: 'text' }] },
  ],
  [
    'renames a result once the whole name is typed',
    { expects: [SIZE, SCOPE] },
    [{ into: 'expects-key-1', type: '_note{Enter}' }],
    { expects: [SIZE, { ...SCOPE, key: 'scope_note' }] },
  ],
  ['removes a result', { expects: [SCOPE, SIZE] }, ['expects-remove-0'], { expects: [SIZE] }],
  [
    'seeds options for a choice result',
    { expects: [SCOPE] },
    ['expects-type-0', 'expects-type-0-option-choice'],
    { expects: [{ ...SCOPE, type: 'choice', options: [] }] },
  ],
  [
    'drops options for another type',
    { expects: [SIZE] },
    ['expects-type-0', 'expects-type-0-option-number'],
    { expects: [{ key: 'size', type: 'number', options: undefined }] },
  ],
  [
    'adds an option to a choice result',
    { expects: [SCOPE, SIZE] },
    [{ into: 'expects-options-1-input', type: 'm{Enter}' }],
    { expects: [SCOPE, { ...SIZE, options: ['xs', 's', 'm'] }] },
  ],
])('%s', async (_name, overrides, edits, patch) => {
  const onChange = vi.fn();
  const step: AskAgentStep = { id: 'a', kind: 'ask_agent', prompt: [], ...overrides };
  render(<AdvancedSection step={step} onChange={onChange} testId="cfg" />);
  await perform(userEvent.setup(), edits);
  expect(onChange).toHaveBeenCalledExactlyOnceWith(patch);
});

it('offers an options editor for choice results only', () => {
  const expects = (['text', 'number', 'list', 'choice'] as const).map((type) => ({ key: type, type }));
  render(
    <AdvancedSection step={{ id: 'a', kind: 'ask_agent', prompt: [], expects }} onChange={vi.fn()} testId="cfg" />,
  );
  expect(screen.getAllByTestId(/-input$/).map((input) => input.dataset.testid)).toEqual([
    'cfg-expects-options-3-input',
  ]);
});
