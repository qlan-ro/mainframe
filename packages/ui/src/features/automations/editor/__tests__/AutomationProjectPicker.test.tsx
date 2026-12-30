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

it('names the only project, and goes back from it to all projects', async () => {
  const onChange = vi.fn();
  render(<AutomationProjectPicker projects={PROJECTS.slice(0, 1)} value="p1" onChange={onChange} />);
  const picker = screen.getByRole('combobox', { name: 'Project' });
  expect(picker).toHaveTextContent('Alpha');
  await userEvent.click(picker);
  await userEvent.click(screen.getByRole('option', { name: 'All projects' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
});

it('offers no choice when no project exists', () => {
  const { container } = render(<AutomationProjectPicker projects={[]} value={null} onChange={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});

it.each([
  ['beside other projects', PROJECTS],
  ['when no project is left', []],
])('says that a removed project is unknown, and lets another be chosen %s', async (_name, projects) => {
  const onChange = vi.fn();
  render(<AutomationProjectPicker projects={projects} listed value="gone" onChange={onChange} />);
  const picker = screen.getByRole('combobox', { name: 'Project' });
  expect(picker).toHaveTextContent('Unknown project');
  await userEvent.click(picker);
  await userEvent.click(screen.getByRole('option', { name: 'All projects' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
});

it('does not call a project unknown before the list has loaded', () => {
  const { container } = render(<AutomationProjectPicker projects={[]} value="p1" onChange={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});
