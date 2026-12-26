/**
 * SkillPicker — what the install band offers between typing a source and
 * pressing Install: a spinner while the probe runs, the probed names as
 * toggles, an explicit "nothing here" line, or — when the probe fails or its
 * output can't be parsed — a manual skill-name field. The degraded path never
 * prints a command for the user to run by hand; the CLI still does the work.
 */
import { StateRow } from '@/features/shared/StateRow';
import { FadeLabel } from '@/components/ui/fade-label';
import { Check } from 'lucide-react';
import type { SkillsCliProbe } from '@qlan-ro/mainframe-types';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface SkillPickerProps {
  probing: boolean;
  onProbeAgain: () => void;
  probe: SkillsCliProbe | null;
  probeError: string | null;
  selected: string[];
  onToggle: (name: string) => void;
  manualName: string;
  onManualNameChange: (name: string) => void;
  disabled: boolean;
}

export function SkillPicker({
  probing,
  onProbeAgain,
  probe,
  probeError,
  selected,
  onToggle,
  manualName,
  onManualNameChange,
  disabled,
}: SkillPickerProps) {
  if (probing) {
    return (
      <div data-testid="skills-section-skill-picker-spinner" className="px-2">
        <StateRow
          state="loading"
          message="Loading the source…"
          onRetry={onProbeAgain}
          testId="skills-section-probe-retry"
        />
      </div>
    );
  }

  if (!probe) return null;

  if (probe.status === 'unparseable') {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-xs text-muted-foreground">
          {probeError ?? "Mainframe couldn't read the skills in this source."} Name the skill to install.
        </p>
        <Input
          data-testid="skills-section-skill-name-input"
          value={manualName}
          disabled={disabled}
          placeholder="skill-name"
          aria-label="Skill name"
          onChange={(e) => onManualNameChange(e.target.value)}
        />
      </div>
    );
  }

  if (probe.skills.length === 0) {
    return (
      <p data-testid="skills-section-skill-picker-empty" className="px-2 py-1.5 text-xs text-muted-foreground">
        This source has no skills.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-0.5">
      {probe.skills.map((skill) => {
        const isSelected = selected.includes(skill.name);
        return (
          <button
            key={skill.name}
            type="button"
            data-testid={`skills-section-skill-option-${skill.name}`}
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onToggle(skill.name)}
            className={cn(
              'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left transition-colors',
              'disabled:pointer-events-none disabled:opacity-[0.45]',
              isSelected ? 'bg-accent' : 'hover:bg-accent',
            )}
          >
            <Check
              className={cn('size-3.5 shrink-0', isSelected ? 'text-accent-ink' : 'text-transparent')}
              aria-hidden
            />
            <FadeLabel className="flex-1 text-sm font-medium text-foreground">{skill.name}</FadeLabel>
            {skill.description ? (
              <FadeLabel className="flex-[2] text-xs text-muted-foreground">{skill.description}</FadeLabel>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
