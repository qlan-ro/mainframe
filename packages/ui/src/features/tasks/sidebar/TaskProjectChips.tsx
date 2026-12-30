/**
 * TaskProjectChips — the create-form's project picker when more than one
 * project is in scope (replaces the `TaskProjectPicker` Select dropdown,
 * 2026-10 redesign): a row of the scoped projects' avatars,
 * side by side with a small gap. The default project arrives pre-selected (via
 * `value`, resolved by the caller — `resolveDefaultTaskProject`) with a primary
 * halo; one click or arrow key moves it.
 *
 * ARIA radiogroup: ←/→ move AND select (roving tabindex), Space/Enter selects
 * the focused avatar. The selected project's name renders beside the row so
 * the choice reads in words, not just color. Renders nothing with fewer than
 * two candidate projects — the caller's own gate (`todo == null`, create mode
 * only) still decides whether to mount this at all.
 */
import { useRef, type KeyboardEvent } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { ProjectAvatar } from '@/features/sessions/ProjectAvatar';
import { useProjectColors } from '@/features/sessions/sidebar/project-color';
import type { Project } from '@qlan-ro/mainframe-types';

const CHIP_SIZE = 24;

interface Props {
  projects: readonly Project[];
  value: string;
  onChange: (projectId: string) => void;
}

function useProjectKeys(projects: Props['projects'], onChange: Props['onChange']) {
  // Keyed by project id, not array index — stable across a reorder.
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>());

  function selectAt(index: number) {
    const project = projects[(index + projects.length) % projects.length];
    if (!project) return;
    onChange(project.id);
    // Roving tabindex: the newly-selected avatar is the only one left in the
    // tab order, so keyboard focus must move there too, not just the
    // visual halo — otherwise a sighted keyboard user sees the selection
    // move while focus stays behind on an element Tab would now skip.
    buttonRefs.current.get(project.id)?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      selectAt(index + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      selectAt(index - 1);
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      selectAt(index);
    }
  }

  return { buttonRefs, handleKeyDown };
}

export function TaskProjectChips({ projects, value, onChange }: Props) {
  const projectColor = useProjectColors();
  const { buttonRefs, handleKeyDown } = useProjectKeys(projects, onChange);
  if (projects.length < 2) return null;
  const selected = projects.find((p) => p.id === value);
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div
        role="radiogroup"
        aria-label="Project"
        data-testid="tasks-edit-project"
        className="flex flex-wrap items-center gap-2 pl-0.75"
      >
        {projects.map((project, index) => {
          const isSelected = project.id === value;
          return (
            <Hint key={project.id} label={project.name}>
              <button
                ref={(el) => {
                  if (el) buttonRefs.current.set(project.id, el);
                  else buttonRefs.current.delete(project.id);
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-testid={`tasks-edit-project-${project.id}`}
                onClick={() => onChange(project.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className="rounded-md focus-visible:focus-line"
              >
                <ProjectAvatar
                  name={project.name}
                  color={projectColor(project.id)}
                  size={CHIP_SIZE}
                  ring={isSelected}
                />
              </button>
            </Hint>
          );
        })}
      </div>
      {selected && <FadeLabel className="min-w-16 flex-1 text-xs text-muted-foreground">{selected.name}</FadeLabel>}
    </div>
  );
}
