import { ChatSelectionToolbar } from './ChatSelectionToolbar';
import { MoveAwareComposer } from '../../session-moves/MoveAwareComposer';
import { TranscriptThread, type TranscriptThreadProps } from './TranscriptThread';

export function ChatThread(props: TranscriptThreadProps = {}) {
  return <TranscriptThread {...props} composer={MoveAwareComposer} SelectionToolbar={ChatSelectionToolbar} />;
}
