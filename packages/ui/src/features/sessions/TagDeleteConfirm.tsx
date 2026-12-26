/**
 * Confirms deleting a tag from the registry.
 *
 * Deleting cascades across every session that carries the tag, which is not
 * recoverable from the UI, so it asks first.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface TagDeleteConfirmProps {
  /** The tag awaiting confirmation; null keeps the dialog closed. */
  tagName: string | null;
  onCancel: () => void;
  onConfirm: (name: string) => void;
}

export function TagDeleteConfirm({ tagName, onCancel, onConfirm }: TagDeleteConfirmProps) {
  return (
    <Dialog
      open={tagName !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent data-testid="sessions-tag-delete-confirm" className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete this tag?</DialogTitle>
          <FadeLabel className="font-medium">{tagName}</FadeLabel>
          <DialogDescription>It goes from every session. You can’t undo this.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" data-testid="sessions-tag-delete-confirm-cancel" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-testid="sessions-tag-delete-confirm-ok"
            onClick={() => {
              if (tagName !== null) onConfirm(tagName);
            }}
          >
            Delete tag
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
