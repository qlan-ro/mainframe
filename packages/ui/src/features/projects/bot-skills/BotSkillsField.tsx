import { StateRow } from '@/features/shared/StateRow';
import { useState } from 'react';
import { PlusIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { FadeLabel } from '@/components/ui/fade-label';
import { missingSkills, type AvailableSkills } from './use-bot-skills';

interface BotSkillsFieldProps {
  selected: string[];
  onChange: (next: string[]) => void;
  available: AvailableSkills;
  /** Said after what the skill names do. */
  note?: string;
  disabled?: boolean;
}

/** Skills a specialist names in its turns, picked from what its provider lists for this project. */
export function BotSkillsField({ selected, onChange, available, note, disabled }: BotSkillsFieldProps) {
  const missing = missingSkills(selected, available.skills);
  return (
    <div className="grid gap-2" data-testid="bot-skills">
      <span className="text-sm font-medium">Skills</span>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((name) => (
            <SelectedSkill
              key={name}
              name={name}
              missing={missing.includes(name)}
              disabled={disabled}
              onRemove={() => onChange(selected.filter((n) => n !== name))}
            />
          ))}
        </div>
      )}
      <SkillPicker
        selected={selected}
        onAdd={(name) => onChange([...selected, name])}
        available={available}
        disabled={disabled}
      />
      <SkillsStatus selected={selected} missing={missing} available={available} note={note} />
    </div>
  );
}

function SelectedSkill(props: { name: string; missing: boolean; disabled?: boolean; onRemove: () => void }) {
  const { name, missing, disabled, onRemove } = props;
  return (
    <Badge
      data-testid={`bot-skill-${name}`}
      data-missing={missing || undefined}
      variant={missing ? 'destructive' : 'secondary'}
      className="max-w-full pr-1"
    >
      <FadeLabel>{name}</FadeLabel>
      {missing && <span className="font-normal">· Not available</span>}
      <button
        type="button"
        data-testid={`bot-skill-remove-${name}`}
        aria-label={`Remove ${name}`}
        disabled={disabled}
        onClick={onRemove}
        className="rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:focus-line"
      >
        <XIcon className="size-3" />
      </button>
    </Badge>
  );
}

const NO_SKILLS = 'This provider has no skills in this project.';

function SkillsLoad({ available }: { available: AvailableSkills }) {
  const retry = { onRetry: available.reload, testId: 'bot-skills-retry' };
  return available.error ? (
    <StateRow state="failed" message="Couldn’t load skills" reason={available.error} {...retry} />
  ) : (
    <StateRow state="loading" message="Loading skills…" {...retry} />
  );
}

function SkillPicker(props: {
  selected: string[];
  onAdd: (name: string) => void;
  available: AvailableSkills;
  disabled?: boolean;
}) {
  const { selected, onAdd, available, disabled } = props;
  const [open, setOpen] = useState(false);
  const options = (available.skills ?? []).filter((skill) => !selected.includes(skill.name));
  const none = available.skills?.length ? 'No more skills to add.' : NO_SKILLS;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) available.request();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          data-testid="bot-skills-add"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="w-full justify-start font-normal text-muted-foreground"
        >
          <PlusIcon />
          Add skill…
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          <CommandInput placeholder="Search skills…" />
          <CommandList>
            <CommandEmpty className="px-2 py-1">
              {available.loading || available.error ? <SkillsLoad available={available} /> : none}
            </CommandEmpty>
            {options.map((skill) => (
              <CommandItem
                key={skill.name}
                data-testid={`bot-skills-option-${skill.name}`}
                value={`${skill.name} ${skill.description}`}
                onSelect={() => {
                  onAdd(skill.name);
                  setOpen(false);
                }}
              >
                <span className="grid min-w-0">
                  <FadeLabel>{skill.name}</FadeLabel>
                  {skill.description && (
                    <FadeLabel className="text-meta text-muted-foreground">{skill.description}</FadeLabel>
                  )}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const NAMES_ONLY = 'The bot is told these skill names. They grant no permissions.';

function SkillsStatus(props: Pick<BotSkillsFieldProps, 'selected' | 'available' | 'note'> & { missing: string[] }) {
  const { selected, missing, available, note } = props;
  if (available.error) return <SkillsLoad available={available} />;
  if (missing.length)
    return (
      <p role="status" className="text-meta text-warning">
        Remove skills this provider doesn’t have in this project to continue.
      </p>
    );
  if (available.loading && selected.length) return <SkillsLoad available={available} />;
  return (
    <p className="text-meta text-muted-foreground">
      {available.skills?.length === 0 ? NO_SKILLS : [NAMES_ONLY, note].filter(Boolean).join(' ')}
    </p>
  );
}
