import { useLayoutStore } from '@/store/layout';
import type { ArtifactLocation } from '@/store/artifact-tab';
import { ArtifactLibrary } from './ArtifactLibrary';
import { ArtifactTabContext } from './tab-context';

interface Props {
  target: ArtifactLocation;
  tabId: string;
  visible: boolean;
}

export default function ArtifactTab({ target, tabId, visible }: Props) {
  function close() {
    const { run, closeRunTab } = useLayoutStore.getState();
    const pane = run?.panes.find((p) => p.tabs.some((t) => t.id === tabId));
    if (pane) closeRunTab(pane.id, tabId);
  }
  return (
    <ArtifactTabContext value={target}>
      <ArtifactLibrary
        visible={visible}
        projectId={target.projectId}
        initialDraftId={'draftId' in target ? target.draftId : undefined}
        initialVersion={'artifactId' in target ? { artifactId: target.artifactId, version: target.version } : undefined}
        onClose={close}
        onChanged={() => undefined}
      />
    </ArtifactTabContext>
  );
}
