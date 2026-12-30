/** The list a modal falls back to when its scope resolves to no project. */
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Project } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ProjectPickList } from '../ProjectPickList';

const project = (id: string, name: string): Project => ({ id, name, path: '/', createdAt: '', lastOpenedAt: '' });
const PROJECTS = [project('z', 'Zulu'), project('b', 'Bravo'), project('a', 'Alpha')];
const onSelect = vi.fn();
const renderList = (projects = PROJECTS) =>
  render(<ProjectPickList surface="board" projects={projects} onSelect={onSelect} />, { wrapper: TooltipProvider });

it('lists the projects by name and reports the one picked', () => {
  renderList();
  expect(screen.getAllByRole('button').map((row) => row.textContent)).toEqual(['AAlpha', 'BBravo', 'ZZulu']);
  fireEvent.click(screen.getByTestId('board-project-a'));
  expect(onSelect).toHaveBeenLastCalledWith('a');
});

it('says what to do when there is no project', () => {
  renderList([]);
  expect(screen.getByTestId('board-project-pick-empty')).toHaveTextContent(
    'No projects yetAdd a project to start tracking tasks here.',
  );
  expect(screen.queryByTestId('board-project-pick')).toBeNull();
});
