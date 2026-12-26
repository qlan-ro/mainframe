import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Project } from '@qlan-ro/mainframe-types';
import { AutomationProjectPicker } from '../AutomationProjectPicker';

const PROJECTS = [
  { id: 'p1', name: 'Alpha' },
  { id: 'p2', name: 'Beta' },
] as Project[];

it('chooses a project by name from the keyboard', async () => {
  function Host() {
    const [value, setValue] = useState<string | null>('p1');
    return <AutomationProjectPicker projects={PROJECTS} value={value} onChange={setValue} />;
  }
  render(<Host />, { wrapper: TooltipProvider });
  const picker = screen.getByRole('combobox', { name: 'Project' });
  expect(picker).toHaveTextContent('Alpha');
  picker.focus();
  await userEvent.keyboard('{Enter}{End}{Enter}');
  expect(picker).toHaveTextContent('Beta');
  await userEvent.keyboard('{Enter}{Home}{Enter}');
  expect(picker).toHaveTextContent('All projects');
});

it.each([
  ['no project exists', [], null],
  ['the only project is chosen', PROJECTS.slice(0, 1), 'p1'],
])('offers no choice when %s', (_name, projects, value) => {
  const { container } = render(<AutomationProjectPicker projects={projects} value={value} onChange={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});
