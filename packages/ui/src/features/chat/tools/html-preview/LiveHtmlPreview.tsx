/** The HTML document the agent is writing, at the end of its turn until its call has a row that shows it. */
import { useContext, useState } from 'react';
import { ExternalLink, FilePen } from 'lucide-react';
import type { HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { ConversationVisibility } from '../../runtime/conversation-visibility';
import { RowDisclosure } from '../../messages/turn/RowDisclosure';
import { useTranscriptScope } from '../../messages/turn/transcript-scope';
import { useTurnSelector } from '../../messages/turn/turn-context';
import { slicesOf } from '../../messages/turn/use-slice-steps';
import { useChatId, useOpenFile } from '../chat-tool-context';
import { PreviewFigure } from './HtmlFilePreview';
import { fileName } from './html-path';
import { useHtmlPreviewsEnabled, useLiveHtml } from './html-previews-context';
import { LiveHtmlFrame } from './LiveHtmlFrame';

function useCallSettled(toolCallId: string | undefined): boolean {
  const { pendingToolIds } = useTranscriptScope();
  return useTurnSelector(({ model }) => {
    if (toolCallId === undefined || model.runningKey === undefined) return false;
    for (const { part } of slicesOf(model, model.runningKey).flatMap((slice) => slice.work))
      if (part.type === 'tool-call' && part.toolCallId === toolCallId)
        return !['running', 'awaiting-approval'].includes(resolveToolStatus(part, pendingToolIds));
    return false;
  }, false);
}

export function LiveHtmlPreview() {
  const live = useLiveHtml();
  const chatId = useChatId();
  const settled = useCallSettled(live?.toolCallId);
  return live && chatId && !settled ? <Writing key={live.toolCallId} live={live} chatId={chatId} /> : null;
}

function Writing({ live, chatId }: { live: NonNullable<HtmlPreviewStatus['live']>; chatId: string }) {
  const { toolCallId, path } = live;
  // A document with no file of its own is published to the chat, whatever the setting.
  const inline = useHtmlPreviewsEnabled() || !path;
  const active = useContext(ConversationVisibility);
  const { openFile } = useOpenFile();
  const [failed, setFailed] = useState(false);
  const title = path ? fileName(path) : 'HTML preview';
  const open = path ? () => openFile(path) : undefined;
  if (inline && !failed)
    return (
      <PreviewFigure caption={`Writing ${title}`} testId="live-html" onOpen={open}>
        {active && (
          <LiveHtmlFrame chatId={chatId} toolCallId={toolCallId} title={title} onFailure={() => setFailed(true)} />
        )}
      </PreviewFigure>
    );
  if (!open) return null;
  return (
    <RowDisclosure
      rowKey={`live-html:${toolCallId}`}
      testId="live-html-row"
      name={`Writing ${title}`}
      statusWord="Running"
      status="running"
      icon={<FilePen />}
      verb="Writing"
      target={title}
      mono
      trailing={<ExternalLink />}
      press={<button type="button" aria-label={`Open ${title} while it is written`} onClick={open} />}
    />
  );
}
