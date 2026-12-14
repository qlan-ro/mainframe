import { ChatSelectionToolbar } from './ChatSelectionToolbar';
import { DesktopThreadComposer } from './DesktopThreadComposer';
import { TranscriptThread, type TranscriptThreadProps } from './TranscriptThread';

export function ChatThread(props: TranscriptThreadProps = {}) {
  return <TranscriptThread {...props} composer={DesktopThreadComposer} SelectionToolbar={ChatSelectionToolbar} />;
}
