import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import type { ConditionRow as Condition } from '../../contract';
import type { TokenDescriptor } from '../../domain/tokens';
import { ConditionRow } from '../ConditionRow';

const token = (type: TokenDescriptor['type'], options?: string[]): TokenDescriptor => ({
  ref: { stepId: 'pick', output: type },
  label: `The ${type}`,
  type,
  sourceKind: 'agent',
  source: 'Ask agent',
  options,
});
const TEXT = token('text');
const CHOICE = token('choice', ['xs', 's', 'm']);
const LIST = token('list');

/** Feeds each edit back in, as the editor does, and reports it without the token it never changes. */
function setup(descriptor: TokenDescriptor, initial: Omit<Condition, 'token'>) {
  const edits = vi.fn();
  function Host() {
    const [condition, setCondition] = useState<Condition>({ token: descriptor.ref, ...initial });
    return (
      <ConditionRow
        condition={condition}
        tokens={[descriptor]}
        onChange={(next) => {
          const { token: ref, ...edit } = next;
          expect(ref).toEqual(descriptor.ref);
          edits(edit);
          setCondition(next);
        }}
        testId="cond"
      />
    );
  }
  render(<Host />);
  return edits;
}

const click = (id: string) => userEvent.click(screen.getByTestId(`cond-${id}`));
/** The shared select is a portalled popover — its options only exist once the trigger is open. */
async function openOptions(id: string) {
  await click(id);
  return screen.getAllByRole('option').map((option) => option.textContent);
}

it.each<[TokenDescriptor, Condition['comparator'], string[]]>([
  [TEXT, 'is', ['is', 'is not', 'contains', 'starts with', 'is one of']],
  [token('number'), 'eq', ['=', 'is not', '<', '>']],
  [CHOICE, 'is', ['is', 'is not', 'is one of']],
])('offers the comparators that fit $label', async (descriptor, comparator, labels) => {
  setup(descriptor, { comparator });
  expect(screen.getByTestId('cond-token')).toHaveTextContent(descriptor.label);
  expect(await openOptions('comparator')).toEqual(labels);
});

it('a comparator that needs no value drops the old one and hides its editor', async () => {
  const edits = setup(LIST, { comparator: 'contains', value: 'ok' });
  expect(screen.getByTestId('cond-value')).toHaveValue('ok');
  await click('comparator');
  await click('comparator-option-is_empty');
  expect(edits).toHaveBeenCalledExactlyOnceWith({ comparator: 'is_empty', value: undefined });
  expect(screen.queryByTestId('cond-value')).not.toBeInTheDocument();
});

it("compares a choice with one of the token's own options", async () => {
  const edits = setup(CHOICE, { comparator: 'is', value: 's' });
  expect(screen.getByTestId('cond-value')).toHaveTextContent('s');
  expect(await openOptions('value')).toEqual(['xs', 's', 'm']);
  await click('value-option-m');
  expect(edits).toHaveBeenCalledExactlyOnceWith({ comparator: 'is', value: 'm' });
});

it('"is one of" toggles choice options in and out of the value', async () => {
  const edits = setup(CHOICE, { comparator: 'is_one_of', value: ['xs'] });
  await click('value-option-s');
  expect(edits).toHaveBeenLastCalledWith({ comparator: 'is_one_of', value: ['xs', 's'] });
  await click('value-option-xs');
  expect(edits).toHaveBeenLastCalledWith({ comparator: 'is_one_of', value: ['s'] });
});

it('"is one of" takes typed values for a token with no options', async () => {
  const edits = setup(TEXT, { comparator: 'is_one_of', value: ['alpha'] });
  expect(screen.getByText('alpha')).toBeInTheDocument();
  await userEvent.type(screen.getByTestId('cond-value-input'), 'beta{Enter}');
  expect(edits).toHaveBeenCalledExactlyOnceWith({ comparator: 'is_one_of', value: ['alpha', 'beta'] });
});
