import { StateRow } from '@/features/shared/StateRow';
import type { ReactNode } from 'react';
import { FileText, Lock } from 'lucide-react';
import type { ArtifactEntry } from './artifact-entries';
import { useOpenArtifact } from './open-artifact';
import { OverviewList, OverviewNote, OverviewSection } from './OverviewSection';
import { OverviewRow, projectLane } from './OverviewRow';

interface Props {
  entries: readonly ArtifactEntry[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
  action?: ReactNode;
  /** Names each row's project, for a list that spans several. */
  projectName?: (entry: ArtifactEntry) => string;
}

export function ArtifactsSection({ entries, loading, failed, retry, action, projectName }: Props) {
  const open = useOpenArtifact();
  return (
    <OverviewSection title="Artifacts" testId="overview-artifacts" action={action}>
      {failed && (
        <StateRow
          state="failed"
          message="Couldn’t load every artifact"
          reason="no answer"
          onRetry={retry}
          testId="overview-artifacts-retry"
        />
      )}
      {loading && !entries.length && !failed && (
        <StateRow
          state="loading"
          message="Loading artifacts…"
          onRetry={retry}
          testId="overview-artifacts-loading-retry"
        />
      )}
      {!loading && !failed && !entries.length && (
        <OverviewNote>No artifacts yet. What an agent makes for you starts here as a private draft.</OverviewNote>
      )}
      <OverviewList label="Artifacts" testId="overview-artifacts" items={entries}>
        {(entry) => (
          <OverviewRow
            key={entry.key}
            testId={`overview-artifact-${entry.key}`}
            icon={entry.own ? <Lock role="img" aria-label="Private" /> : <FileText aria-hidden />}
            title={entry.title}
            lanes={[
              { id: 'detail', text: entry.detail, className: projectName ? 'w-52' : 'max-w-60' },
              ...(projectName ? [projectLane(projectName(entry))] : []),
            ]}
            onOpen={() => void open(entry.target)}
          />
        )}
      </OverviewList>
    </OverviewSection>
  );
}
