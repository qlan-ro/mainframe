import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ChatFileView } from '@/features/chat/mentioned-files/ChatFileView';
import { fileName } from '@/features/chat/mentioned-files/mentioned-files';
import { useChatFile } from '@/features/chat/mentioned-files/use-chat-file';
import { PreviewLoading } from '@/features/url-tab/PreviewLoading';
import { onSurfaceIntent } from '@/store/surface-intents';

interface OpenFile {
  path: string;
  line?: number;
}

function FileBody({ path, line }: OpenFile) {
  const file = useChatFile(path, true);
  const [failed, setFailed] = useState(false);
  if (file === undefined) return <PreviewLoading />;
  if (file && !failed)
    return <ChatFileView path={path} file={file} full line={line} onFailure={() => setFailed(true)} />;
  return (
    <p role="alert" className="grid h-full place-items-center p-4">
      This file couldn’t be loaded.
    </p>
  );
}

/** The phone has no Workspace: a file opens over the whole transcript. */
export function EmbedFileDialog() {
  const [file, setFile] = useState<OpenFile>();
  useEffect(() => onSurfaceIntent((intent) => intent.type === 'open-file' && setFile(intent)), []);
  return (
    <Dialog open={file !== undefined} onOpenChange={(open) => !open && setFile(undefined)}>
      {file && (
        <DialogContent
          data-testid="embed-file"
          closeButtonClassName="top-0.5 right-0.5 size-11"
          className="top-0 left-0 flex h-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 ring-0 sm:max-w-none"
        >
          <DialogTitle className="flex h-12 shrink-0 items-center border-b pr-14 pl-4 text-sm">
            <span className="truncate">{fileName(file.path)}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">{file.path}</DialogDescription>
          <div className="relative min-h-0 flex-1">
            <FileBody key={file.path} {...file} />
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
