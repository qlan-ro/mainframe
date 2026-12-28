/**
 * ContextFileItem — a file row in Mentioned files or Skills: basename (or
 * display name), a word at the end saying why the file is here, and the full
 * path in the name's tooltip.
 */
import { FileText } from 'lucide-react';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { PanelRow } from './PanelSection';

interface ContextFileItemProps {
  path: string;
  displayName?: string;
  reason?: string;
  testId?: string;
}

export function ContextFileItem({ path, displayName, reason, testId }: ContextFileItemProps) {
  return (
    <PanelRow
      data-testid={testId ?? `session-panel-session-item-${path}`}
      aria-label={reason ? `${path}, ${reason}` : path}
      onClick={() => emitSurfaceIntent({ type: 'open-file', path })}
      icon={<FileText />}
      label={displayName ?? path.split('/').pop() ?? path}
      tooltip={path}
      value={reason}
    />
  );
}
