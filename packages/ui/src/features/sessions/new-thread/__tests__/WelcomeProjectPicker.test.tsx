import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.mock('../../use-projects', () => ({
  useProjects: () => ({
    projects: ['archived', 'mainframe', 'sidecar', 'idle'].map((id) => ({ id, name: `The ${id}` })),
  }),
}));
vi.mock('@assistant-ui/react', () => {
  const session = (status: string, projectId: string, updatedAt: number) => ({
    id: `chat-${projectId}`,
    status,
    custom: { projectId, updatedAt },
  });
  const threadItems = [
    session('archived', 'archived', 999),
    session('regular', 'mainframe', 100),
    session('regular', 'sidecar', 200),
  ];
  return { useAuiState: (select: (s: unknown) => unknown) => select({ threads: { threadItems } }) };
});

import { WelcomeProjectPicker } from '../WelcomeProjectPicker';

const onSelect = vi.fn();
const picker = (projectId: string | null | undefined) => (
  <TooltipProvider>
    <WelcomeProjectPicker projectId={projectId} onSelect={onSelect} />
  </TooltipProvider>
);
const trigger = () => screen.getByTestId('welcome-project');
/** Radix menu triggers open on pointerdown, not click. */
const open = () => fireEvent.pointerDown(trigger(), { button: 0 });

it('names the project chosen, the choice of none, and the lack of a choice', () => {
  const { rerender } = render(picker(undefined));
  expect(trigger()).toHaveTextContent('Choose a project');
  expect(trigger()).toHaveAccessibleName('Project: not chosen');
  for (const [projectId, label] of [
    ['mainframe', 'The mainframe'],
    [null, 'No project'],
  ] as const) {
    rerender(picker(projectId));
    expect(trigger()).toHaveTextContent(label);
    expect(trigger()).toHaveAccessibleName(`Project: ${label}`);
  }
});

it('shows no checked item while unpicked, and reports a chosen project or No project', () => {
  onSelect.mockReset();
  render(picker(undefined));
  open();
  const items = screen.getAllByRole('menuitemradio');
  expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'false', 'false']);
  fireEvent.click(screen.getByTestId('welcome-project-picker-no-project'));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(null);
});

it('offers every project by its latest live session, with the current one checked, or none', () => {
  onSelect.mockReset();
  const { rerender } = render(picker('mainframe'));
  rerender(picker('sidecar'));
  open();
  const items = screen.getAllByRole('menuitemradio');
  expect(
    items.map((item) => [item.getAttribute('aria-label') ?? item.textContent, item.getAttribute('aria-checked')]),
  ).toEqual([
    ['The sidecar', 'true'],
    ['The mainframe', 'false'],
    ['The archived', 'false'],
    ['The idle', 'false'],
    ['No project', 'false'],
  ]);
  fireEvent.click(items[1]!);
  expect(onSelect).toHaveBeenLastCalledWith('mainframe');

  open();
  fireEvent.click(screen.getByTestId('welcome-project-picker-no-project'));
  expect(onSelect).toHaveBeenLastCalledWith(null);
  expect(onSelect).toHaveBeenCalledTimes(2);
});

it('keeps the project on empty Enter and accepts the row focused with ArrowDown', () => {
  onSelect.mockReset();
  render(picker('mainframe'));
  open();
  const search = screen.getByTestId('welcome-project-search');
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  const row = screen.getByRole('menuitemradio', { name: 'The sidecar' });
  expect(row).toHaveFocus();
  fireEvent.keyDown(row, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('sidecar');
});

it('chooses a project by a substring without leaving the keyboard', () => {
  onSelect.mockReset();
  render(picker(undefined));
  open();
  const search = screen.getByTestId('welcome-project-search');
  fireEvent.change(search, { target: { value: 'FRAME' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('mainframe');
});
