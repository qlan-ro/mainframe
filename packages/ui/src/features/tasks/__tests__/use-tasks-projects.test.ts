// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSessionFilters } from '@/store/session-filters';
import { useTasksProjects } from '../use-tasks-projects';

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: ['proj-1', 'proj-2', 'proj-3'].map((id) => ({ id, name: id })) }),
}));

it('covers every project, whatever the sidebar shows', () => {
  useSessionFilters.setState({ filterProjectIds: new Set(['proj-3']) });
  const { result } = renderHook(() => useTasksProjects());
  expect(result.current).toEqual(['proj-1', 'proj-2', 'proj-3']);
});
