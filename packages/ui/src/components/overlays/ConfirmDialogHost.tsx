/**
 * ConfirmDialogHost — app-root outlet for the confirm bridge.
 * Reads the pending request from useConfirmBridge and renders a ConfirmDialog
 * that resolves the bridge promise on confirm or cancel.
 */
import { useMemo } from 'react';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { claimsFor, heldConversation } from '@/lib/conversation-focus';

export function ConfirmDialogHost() {
  const pending = useConfirmBridge((s) => s.pending);
  const resolve = useConfirmBridge((s) => s.resolve);
  const start = useConfirmBridge((s) => s.start);
  const action = pending?.action;
  // Who asked, read before the dialog takes the focus: it counts as that conversation.
  const asker = useMemo(() => (pending ? heldConversation() : null), [pending]);
  return (
    <div className="contents" {...(asker ? claimsFor(asker) : undefined)}>
      <ConfirmDialog
        open={pending != null}
        title={pending?.title ?? ''}
        {...pending}
        request={pending}
        action={
          action &&
          (async () => {
            if (start(pending)) await action();
          })
        }
        onConfirm={() => {
          if (pending === useConfirmBridge.getState().pending) resolve(true);
        }}
        onCancel={() => resolve(false)}
        testid={pending?.testid ?? 'confirm-dialog'}
      />
    </div>
  );
}
