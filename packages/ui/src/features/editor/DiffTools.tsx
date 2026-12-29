import { ArrowDown, ArrowUp, FileText } from 'lucide-react';
import { TabTool } from '@/features/workspace-tab/TabButtons';
import { emitSurfaceIntent } from '@/store/surface-intents';
import type { DiffStats } from './CmDiffEditor';
import { nextChange, prevChange } from './diff-nav';
import { EditorFind } from './EditorFind';

interface DiffToolsProps {
  path: string;
  count: number;
  /** The number of the change that is now in view. */
  onStep: (change: number | null) => void;
}

export function DiffTools({ path, count, onStep }: DiffToolsProps) {
  const none = count === 0 ? 'No changes in this file' : undefined;
  return (
    <>
      <EditorFind />
      <TabTool
        icon={ArrowUp}
        label="Previous change"
        testId="diff-prev-change"
        disabledReason={none}
        onClick={() => onStep(prevChange())}
      />
      <TabTool
        icon={ArrowDown}
        label="Next change"
        testId="diff-next-change"
        disabledReason={none}
        onClick={() => onStep(nextChange())}
      />
      <TabTool
        worded
        icon={FileText}
        label="Open file"
        testId="diff-open-file"
        onClick={() => emitSurfaceIntent({ type: 'open-file', path, resolved: true })}
      />
    </>
  );
}

export function LineCounts({ additions, deletions }: DiffStats) {
  return (
    <span className="shrink-0" aria-label={`${additions} added, ${deletions} removed`}>
      <span className="text-mf-diff-add-text">+{additions}</span>{' '}
      <span className="text-mf-diff-del-text">−{deletions}</span>
    </span>
  );
}
