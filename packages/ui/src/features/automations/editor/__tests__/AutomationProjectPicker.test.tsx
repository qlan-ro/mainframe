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

it('arrow keys move and select the neighbouring chip, wrapping at the ends', async () => {
  function Host() {
    const [value, setValue] = useState<string | null>('p1');
    return <AutomationProjectPicker projects={PROJECTS} value={value} onChange={setValue} />;
  }
  render(<Host />, { wrapper: TooltipProvider });
  const selected = () => ({
    checked: screen.getAllByRole('radio', { checked: true }).map((chip) => chip.dataset.testid),
    name: screen.getByTestId('automations-editor-project-name').textContent,
  });
  expect(selected()).toEqual({ checked: ['automations-editor-project-p1'], name: 'Alpha' });

  screen.getByTestId('automations-editor-project-p1').focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(selected()).toEqual({ checked: ['automations-editor-project-p2'], name: 'Beta' });
  await userEvent.keyboard('{ArrowRight}');
  expect(selected()).toEqual({ checked: ['automations-editor-project-all'], name: 'All projects' });
  await userEvent.keyboard('{ArrowLeft}');
  expect(selected()).toEqual({ checked: ['automations-editor-project-p2'], name: 'Beta' });
});

it.each([
  ['no project exists', [], null],
  ['the only project is chosen', PROJECTS.slice(0, 1), 'p1'],
])('offers no choice when %s', (_name, projects, value) => {
  const { container } = render(<AutomationProjectPicker projects={projects} value={value} onChange={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});
