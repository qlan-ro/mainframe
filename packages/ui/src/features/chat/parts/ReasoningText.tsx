import { useAui, useAuiState } from '@assistant-ui/react';
import { useSmoothText } from './use-smooth-text';

/** The reasoning text, read from the part scope it is mounted in. */
export const ReasoningText = () => {
  // Native scoped reasoning ranges use text-part providers.
  const text = useAuiState((s) => (s.part.type === 'reasoning' || s.part.type === 'text' ? s.part.text : ''));
  const running = useAuiState((s) => s.part.status.type === 'running');
  const aui = useAui();
  const part = useAuiState(() => aui.part);
  return <>{useSmoothText(text, running, { part })}</>;
};
