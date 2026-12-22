import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { isTouchTranscript } from '../../transcript-density';
import { HtmlFileView } from './HtmlFileView';
import { LiveHtmlFrame } from './LiveHtmlFrame';

/** A saved file by its path, or the document a call is writing by the call's id. */
export type HtmlPage = { title: string } & (
  { chatId: string | undefined; path: string } | { chatId: string; toolCallId: string }
);

function PageFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="grid h-full place-content-center justify-items-center gap-3 p-4 text-center text-sm">
      <p>This page couldn’t be loaded.</p>
      <Button size="sm" variant="outline" data-testid="html-page-retry" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function HtmlPageDialog({ page, onClose }: { page: HtmlPage; onClose: () => void }) {
  const [failed, setFailed] = useState(false);
  const fail = () => setFailed(true);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-testid="html-page"
        aria-describedby={undefined}
        closeButtonClassName={isTouchTranscript() ? 'top-0 right-1 size-11' : 'top-1.5 right-2'}
        className={cn(
          'grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0',
          isTouchTranscript()
            ? 'h-dvh max-w-full rounded-none sm:max-w-full'
            : 'h-[calc(100dvh-4rem)] sm:max-w-[min(75rem,calc(100%-4rem))]',
        )}
      >
        <DialogTitle className="flex h-11 min-w-0 items-center border-b pr-14 pl-4 text-sm">
          <span className="truncate">{page.title}</span>
        </DialogTitle>
        {failed ? (
          <PageFailure onRetry={() => setFailed(false)} />
        ) : 'toolCallId' in page ? (
          <LiveHtmlFrame {...page} onFailure={fail} />
        ) : (
          <HtmlFileView {...page} onFailure={fail} />
        )}
      </DialogContent>
    </Dialog>
  );
}
