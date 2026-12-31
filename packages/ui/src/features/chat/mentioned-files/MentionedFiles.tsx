import { FadeLabel } from '@/components/ui/fade-label';
import { useContext, useMemo, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import type { MessageSlice } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { useUiPrefs } from '@/store/ui-prefs';
import { cn } from '@/lib/utils';
import { FromAnotherWorker } from '../links/another-worker';
import { RowAction } from '../messages/turn/RowDisclosure';
import { ConversationVisibility } from '../runtime/conversation-visibility';
import { useIntentPath } from '../tools/chat-file-bases';
import { useOpenFile } from '../tools/chat-tool-context';
import { usePreviewVisibility } from '../tools/html-preview/use-preview-visibility';
import { ChatFileView } from './ChatFileView';
import { fileName, mentionedFiles } from './mentioned-files';
import { useChatFile } from './use-chat-file';

/** One file, read once it is on screen. One that can't be read shows nothing: the reply still names it. */
function MentionedFile({ path }: { path: string }) {
  const { openFile } = useOpenFile();
  const intentPath = useIntentPath();
  const slot = useRef<HTMLDivElement>(null);
  const visible = usePreviewVisibility(slot);
  const shown = useContext(ConversationVisibility) && visible;
  const { file } = useChatFile(intentPath(path), shown);
  const [failed, setFailed] = useState(false);
  const title = fileName(path);
  return (
    <div ref={slot} className="min-w-0">
      {file && !failed && (
        <figure data-testid={`chat-file-${title}`} className="my-1.5 overflow-hidden rounded-lg border">
          <figcaption className="flex min-h-8 items-center gap-2 border-b pr-1 pl-3 text-xs text-muted-foreground">
            <FadeLabel className="flex-1">{title}</FadeLabel>
            <RowAction label={`Open ${title}`} testId={`chat-file-open-${title}`} onClick={() => openFile(path)}>
              <Maximize2 />
            </RowAction>
          </figcaption>
          <div className={cn('bg-muted', 'document' in file && 'h-105')}>
            {(shown || 'image' in file) && <ChatFileView path={path} file={file} onFailure={() => setFailed(true)} />}
          </div>
        </figure>
      )}
    </div>
  );
}

/** The HTML pages and images a finished reply mentions, under it. */
export function MentionedFiles({ units }: { units: MessageSlice['answer'] }) {
  const elsewhere = useContext(FromAnotherWorker);
  const wanted = useUiPrefs((s) => s.showMentionedFiles);
  const enabled = wanted && !elsewhere;
  const paths = useMemo(() => {
    if (!enabled) return [];
    return mentionedFiles(units.map(({ part }) => (part.type === 'text' ? part.text : '')).join('\n\n'));
  }, [enabled, units]);
  return paths.map((path) => <MentionedFile key={path} path={path} />);
}
