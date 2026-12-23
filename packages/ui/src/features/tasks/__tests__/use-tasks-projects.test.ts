// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTasksProjects } from '../use-tasks-projects';

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: ['proj-1', 'proj-2', 'proj-3'].map((id) => ({ id, name: id })) }),
}));

it('covers every project on this worker', () => {
  const { result } = renderHook(() => useTasksProjects());
  expect(result.current).toEqual(['proj-1', 'proj-2', 'proj-3']);
});
