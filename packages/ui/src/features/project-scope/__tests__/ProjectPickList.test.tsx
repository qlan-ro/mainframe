/** The list a modal falls back to when its scope resolves to no project. */
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Project } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ProjectPickList } from '../ProjectPickList';

const project = (id: string, name: string): Project => ({ id, name, path: '/', createdAt: '', lastOpenedAt: '' });
const PROJECTS = [project('z', 'Zulu'), project('b', 'Bravo'), project('a', 'Alpha')];
const onSelect = vi.fn();
const renderList = (filterProjectId: string | null, projects = PROJECTS) =>
  render(
    <ProjectPickList surface="board" projects={projects} filterProjectId={filterProjectId} onSelect={onSelect} />,
    { wrapper: TooltipProvider },
  );

it.each([
  ['z', ['ZZulu', 'AAlpha', 'BBravo']],
  [null, ['AAlpha', 'BBravo', 'ZZulu']],
])('lists the project the sidebar filters on (%s) first, the rest by name, and reports the one picked', (id, names) => {
  renderList(id);
  expect(screen.getAllByRole('button').map((row) => row.textContent)).toEqual(names);
  fireEvent.click(screen.getByTestId('board-project-a'));
  expect(onSelect).toHaveBeenLastCalledWith('a');
});

it('says what to do when there is no project', () => {
  renderList(null, []);
  expect(screen.getByTestId('board-project-pick-empty')).toHaveTextContent(
    'No projects yetAdd a project to start tracking tasks here.',
  );
  expect(screen.queryByTestId('board-project-pick')).toBeNull();
});
