import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Project } from '@qlan-ro/mainframe-types';
import { TaskProjectChips } from '../TaskProjectChips';

const PROJECTS: Project[] = [
  { id: 'proj-1', name: 'Mainframe', path: '/repos/mainframe' } as Project,
  { id: 'proj-2', name: 'Sidecar', path: '/repos/sidecar' } as Project,
  { id: 'proj-3', name: 'Zygote', path: '/repos/zygote' } as Project,
];

describe('TaskProjectChips', () => {
  it.each([
    ['ArrowRight wraps forward', 'proj-3', 'proj-3', '{ArrowRight}', 'proj-1'],
    ['ArrowLeft wraps backward', 'proj-1', 'proj-1', '{ArrowLeft}', 'proj-3'],
    ['Enter selects the focused avatar', 'proj-1', 'proj-2', '{Enter}', 'proj-2'],
  ])('%s', async (_name, value, focused, key, expected) => {
    const onChange = vi.fn();
    render(<TaskProjectChips projects={PROJECTS} value={value} onChange={onChange} />);
    screen.getByTestId(`tasks-edit-project-${focused}`).focus();
    await userEvent.keyboard(key);
    expect(onChange).toHaveBeenCalledWith(expected);
  });

  it('names each avatar in its tooltip', async () => {
    render(<TaskProjectChips projects={PROJECTS} value="proj-1" onChange={vi.fn()} />);
    await userEvent.hover(screen.getByTestId('tasks-edit-project-proj-2'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Sidecar');
  });
});
