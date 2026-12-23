/** EditorHeader — the editor's title bar, with Cancel and Save. */
import { Check, Zap } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';

export interface EditorHeaderProps {
  title: string;
  saveLabel: string;
  canSave: boolean;
  onCancel: () => void;
  onSave: () => void;
}

export function EditorHeader({ title, saveLabel, canSave, onCancel, onSave }: EditorHeaderProps) {
  return (
    <div className="flex h-[52px] shrink-0 items-center gap-[12px] border-b border-border px-4">
      <Zap size={15} className="shrink-0 text-accent-ink" aria-hidden />
      <FadeLabel className="flex-1 text-base font-semibold tracking-tight text-foreground">{title}</FadeLabel>
      <Button size="sm" variant="outline" data-testid="automations-editor-cancel" onClick={onCancel}>
        Cancel
      </Button>
      <Button size="sm" data-testid="automations-editor-save" disabled={!canSave} onClick={onSave}>
        <Check aria-hidden />
        {saveLabel}
      </Button>
    </div>
  );
}
