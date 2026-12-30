/** EditorHeader — the editor's name in the view's bar, with Cancel and Save. */
import { Zap } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { InViewHeader } from '@/lib/view-header';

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
    <InViewHeader>
      <Zap aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <FadeLabel className="flex-1 text-sm font-semibold">{title}</FadeLabel>
      <Button variant="outline" data-testid="automations-editor-cancel" onClick={onCancel}>
        Cancel
      </Button>
      <Button data-testid="automations-editor-save" busy={saving} disabledReason={problem} onClick={onSave}>
        {saveLabel}
      </Button>
    </InViewHeader>
  );
}
