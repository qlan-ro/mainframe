import { useContext, useRef, useState, type ReactNode } from 'react';
import { Maximize2 } from 'lucide-react';
import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { RowAction } from '../../messages/turn/RowDisclosure';
import { useChatId, useOpenFile } from '../chat-tool-context';
import { fileName } from './html-path';
import { HtmlFileView } from './HtmlFileView';
import { usePreviewVisibility } from './use-preview-visibility';

/** A document in the transcript: its name over a frame of one height, whatever is in it. */
export function PreviewFigure({
  caption,
  testId,
  onOpen,
  children,
}: {
  caption: string;
  testId: string;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <figure data-testid={testId} className="my-1.5 min-w-0 overflow-hidden rounded-lg border">
      <figcaption className="flex min-h-8 items-center gap-2 border-b pr-1 pl-3 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">{caption}</span>
        {onOpen && (
          <RowAction label={`Open ${caption}`} testId={`${testId}-open`} onClick={onOpen}>
            <Maximize2 />
          </RowAction>
        )}
      </figcaption>
      <div className="h-105 bg-muted">{children}</div>
    </figure>
  );
}

/** An HTML file of the chat's, read once it is on screen. One that can't be read stays the link or row it is. */
export function HtmlFilePreview({ path }: { path: string }) {
  const chatId = useChatId();
  const { openFile } = useOpenFile();
  const active = useContext(ConversationVisibility);
  const slot = useRef<HTMLDivElement>(null);
  const visible = usePreviewVisibility(slot);
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  const title = fileName(path);
  return (
    <PreviewFigure caption={title} testId={`html-file-${title}`} onOpen={() => openFile(path)}>
      <div ref={slot} className="size-full">
        {active && visible && (
          <HtmlFileView chatId={chatId} path={path} title={title} onFailure={() => setFailed(true)} />
        )}
      </div>
    </PreviewFigure>
  );
}
