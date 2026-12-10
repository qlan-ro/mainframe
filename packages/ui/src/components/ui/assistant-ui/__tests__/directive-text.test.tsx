import { render, screen } from '@testing-library/react';
import { AtSign, Wrench } from 'lucide-react';
import type { Unstable_DirectiveFormatter } from '@assistant-ui/react';
import { expect, it } from 'vitest';
import { createDirectiveText } from '../directive-text';

const formatter: Unstable_DirectiveFormatter = {
  serialize: () => '',
  parse: () => [
    { kind: 'text', text: 'see ' },
    { kind: 'mention', type: 'mention', label: '@a.ts', id: 'a.ts' },
    { kind: 'mention', type: 'command', label: '/fix', id: 'fix' },
    { kind: 'mention', type: 'session', label: '@session[Foo]', id: 'Foo' },
  ],
};

it('renders a directive with its type’s renderer, else as plain text, else as a chip with its icon', () => {
  const Text = createDirectiveText(formatter, {
    iconMap: { mention: AtSign, command: Wrench },
    plainTypes: ['mention', 'session'],
    renderers: { session: ({ id }) => <mark>{id}</mark> },
  });
  const { container } = render(<Text type="text" text="hi" status={{ type: 'complete' }} />);

  const chips = container.querySelectorAll('[data-slot="directive-text-chip"]');
  expect([...chips].map((chip) => chip.textContent)).toEqual(['/fix']);
  expect(chips[0]!.querySelector('.lucide-wrench')).toBeInTheDocument();
  expect(screen.getByText('@a.ts')).toHaveClass('text-accent-ink');
  expect(screen.getByText('Foo').tagName).toBe('MARK');
  expect(container).toHaveTextContent(/^see @a\.ts\/fixFoo$/);
  expect(container.querySelectorAll('svg')).toHaveLength(1);
});
