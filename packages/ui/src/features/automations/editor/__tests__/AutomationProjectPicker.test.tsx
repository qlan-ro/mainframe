import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Project } from '@qlan-ro/mainframe-types';
import { AutomationProjectPicker, resolveDefaultProjectId } from '../AutomationProjectPicker';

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

it.each([[[]], [PROJECTS.slice(0, 1)]])('offers no choice when there is none to make: %j', (projects) => {
  const { container } = render(<AutomationProjectPicker projects={projects} value={null} onChange={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});

it.each<[string, Project[], string | null, string | null]>([
  ['the active project', PROJECTS, 'p2', 'p2'],
  ['the first one when the active project is out of scope', PROJECTS, 'elsewhere', 'p1'],
  ['the first one when no project is active', PROJECTS, null, 'p1'],
  ['no project when there is none', [], null, null],
])('a new automation defaults to %s', (_name, scoped, active, expected) => {
  expect(resolveDefaultProjectId(scoped, active)).toBe(expected);
});
