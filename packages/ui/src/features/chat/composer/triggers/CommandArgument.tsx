import { useAuiState } from '@assistant-ui/react';
import { useChatSkills } from '@/features/skills/use-chat-skills';
import { ChipLabel } from '../lexical/ComposerChip';

export function CommandArgument({ chips = false }: { chips?: boolean }) {
  const name = useAuiState((s) => /^\/([^\s]+) $/u.exec(s.composer.text)?.[1]);
  const { slash } = useChatSkills();
  if (!name) return null;
  const command = slash.commands.find((entry) => entry.name === name);
  const skill = !command && slash.skills.find((entry) => (entry.invocationName ?? entry.name) === name);
  const hint = command?.argumentHint ?? (skill && skill.argumentHint);
  if (!hint) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden whitespace-pre px-1 pt-0.5 font-sans text-composer-input text-muted-foreground select-none">
      <span aria-hidden className="invisible">
        {chips ? (
          <ChipLabel directiveType={command ? 'command' : 'skill'} label={'/' + name} mirror />
        ) : (
          '/' + name
        )}{' '}
      </span>
      <span role="status" aria-label="Command argument">
        {hint}
      </span>
    </div>
  );
}
