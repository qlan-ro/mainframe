import { useAui } from '@assistant-ui/react';
import { useOpenNewThreadDraft } from './use-open-new-thread-draft';

const opening = new WeakSet<object>();

export function useStartNewSession(): () => void {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();

  return () => {
    if (opening.has(threads)) return;
    opening.add(threads);
    void openNewThreadDraft({ projectId: null })
      .catch(() => undefined)
      .finally(() => opening.delete(threads));
  };
}
