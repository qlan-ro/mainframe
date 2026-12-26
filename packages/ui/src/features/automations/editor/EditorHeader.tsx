/** EditorHeader — the editor's title bar, with Cancel and Save. */
import { Zap } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';

export interface EditorHeaderProps {
  title: string;
  saveLabel: string;
  saving: boolean;
  /** Why it can't be saved yet. */
  problem?: string;
  onCancel: () => void;
  onSave: () => void;
}

export function EditorHeader({ title, saveLabel, saving, problem, onCancel, onSave }: EditorHeaderProps) {
  return (
    <div className="flex h-[52px] shrink-0 items-center gap-[12px] border-b border-border px-4">
      <Zap size={15} className="shrink-0 text-accent-ink" aria-hidden />
      <FadeLabel className="flex-1 text-base font-semibold tracking-tight text-foreground">{title}</FadeLabel>
      <Button variant="outline" data-testid="automations-editor-cancel" onClick={onCancel}>
        Cancel
      </Button>
      <Button data-testid="automations-editor-save" busy={saving} disabledReason={problem} onClick={onSave}>
        {saveLabel}
      </Button>
    </div>
  );
}
