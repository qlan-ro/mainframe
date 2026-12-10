// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const PROJECTS = [
  { id: 'proj-1', name: 'Mainframe', path: '/repos/mainframe' },
  { id: 'proj-2', name: 'Sidecar', path: '/repos/sidecar' },
  { id: 'proj-3', name: 'Zygote', path: '/repos/zygote' },
];

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: PROJECTS, loading: false, reloadProjects: vi.fn(), removeProjectFromList: vi.fn() }),
}));

import { useTasksProjects } from '../use-tasks-projects';
import { useSessionFilters } from '@/store/session-filters';

beforeEach(() => {
  useSessionFilters.setState({ filterProjectIds: new Set() });
});

describe('useTasksProjects', () => {
  it('resolves a scoped set in list order and drops ids the project list no longer knows', () => {
    useSessionFilters.setState({ filterProjectIds: new Set(['proj-3', 'deleted-project', 'proj-1']) });
    const { result } = renderHook(() => useTasksProjects());
    expect(result.current).toEqual(['proj-1', 'proj-3']);
  });
});
