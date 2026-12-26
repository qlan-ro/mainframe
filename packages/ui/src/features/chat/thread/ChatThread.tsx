import { WorkspaceFind } from '../find/WorkspaceFind';
import { ChatSelectionToolbar } from './ChatSelectionToolbar';
import { MoveAwareComposer } from '../../session-moves/MoveAwareComposer';
import { TranscriptThread, type TranscriptThreadProps } from './TranscriptThread';

export function ChatThread(props: TranscriptThreadProps = {}) {
  return (
    <TranscriptThread
      {...props}
      header={props.header ?? <WorkspaceFind />}
      composer={MoveAwareComposer}
      SelectionToolbar={ChatSelectionToolbar}
    />
  );
}
