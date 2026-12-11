import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DisclosureScope, DisclosureStateProvider, useRetainedValue } from '../disclosure-state';
import { Collapsible, CollapsibleTrigger } from '../collapsible';

function Card({ name, controlled = false }: { name: string; controlled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <DisclosureScope id={name}>
      <Collapsible data-testid="card" {...(controlled ? { open, onOpenChange: setOpen } : {})}>
        <CollapsibleTrigger>{name}</CollapsibleTrigger>
      </Collapsible>
      <button onClick={() => setOpen(true)}>Automatically open {name}</button>
    </DisclosureScope>
  );
}

function Output() {
  const [value, setValue] = useRetainedValue('output', 'preview');
  const load = () => {
    setValue('full');
    setValue((text) => `${text} output`);
  };
  return <button onClick={load}>{value}</button>;
}

const transcript = (mounted: boolean) => (
  <DisclosureStateProvider>
    {mounted && (
      <>
        <Card name="opened" />
        <Card name="untouched" />
        <Card name="automatic" controlled />
        <Output />
      </>
    )}
  </DisclosureStateProvider>
);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const expanded = () =>
  ['opened', 'untouched', 'automatic'].filter((name) => screen.queryByRole('button', { name, expanded: true }));

it('brings back each card as it was, and fetched output, when the virtualized rows mount again', () => {
  const view = render(transcript(true));
  click('opened');
  // Opened and closed by hand first: the later automatic opening has to win over that choice.
  click('automatic');
  click('automatic');
  click('Automatically open automatic');
  click('preview');
  expect(expanded()).toEqual(['opened', 'automatic']);

  view.rerender(transcript(false));
  view.rerender(transcript(true));
  expect(expanded()).toEqual(['opened', 'automatic']);
  expect(screen.getByRole('button', { name: 'full output' })).toBeVisible();
});
