import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { validateBranchName } from '../config-toolbar/WorktreeNewForm';

interface NewBranchNameProps {
  name: string;
  /** Unknown until the branches are read. */
  suggested: string | undefined;
  onChange: (name: string) => void;
}

/** The new worktree's branch. A field left empty or not valid stands for the suggested name. */
export function NewBranchName({ name, suggested, onChange }: NewBranchNameProps) {
  const [text, setText] = useState(name);
  const [opened] = useState(name);
  const fallback = suggested ?? opened;
  const invalid = text === '' ? null : validateBranchName(text);
  return (
    <div className="flex flex-col gap-1 border-t border-border px-2 py-2" onKeyDown={(e) => e.stopPropagation()}>
      <Label htmlFor="composer-new-branch-name" className="text-xs text-muted-foreground">
        New branch
      </Label>
      <Input
        id="composer-new-branch-name"
        data-testid="composer-worktree-branch-name"
        value={text}
        placeholder={fallback}
        aria-invalid={invalid != null}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          onChange(validateBranchName(next) == null ? next : fallback);
        }}
        onBlur={() => {
          if (validateBranchName(text) != null) setText(fallback);
        }}
        className="h-7 text-sm"
      />
      {invalid && <span className="text-xs text-fail">{invalid}</span>}
    </div>
  );
}
