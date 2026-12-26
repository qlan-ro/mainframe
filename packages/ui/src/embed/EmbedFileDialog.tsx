import { FadeLabel } from '@/components/ui/fade-label';
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ChatFileView } from '@/features/chat/mentioned-files/ChatFileView';
import { fileName } from '@/features/chat/mentioned-files/mentioned-files';
import { useChatFile } from '@/features/chat/mentioned-files/use-chat-file';
import { CenteredState } from '@/features/shared/CenteredState';
import { onSurfaceIntent } from '@/store/surface-intents';

interface OpenFile {
  path: string;
  line?: number;
}

function FileBody({ path, line }: OpenFile) {
  const { file, retry } = useChatFile(path, true);
  const [failed, setFailed] = useState(false);
  if (file === undefined)
    return <CenteredState state="loading" message="Loading the file…" onRetry={retry} testId="embed-file-retry" />;
  if (file && !failed)
    return <ChatFileView path={path} file={file} full line={line} onFailure={() => setFailed(true)} />;
  return (
    <CenteredState
      state="failed"
      message="Couldn’t load the file"
      reason="The worker didn’t send it"
      onRetry={() => {
        setFailed(false);
        retry();
      }}
      testId="embed-file-retry"
    />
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
            <FadeLabel>{fileName(file.path)}</FadeLabel>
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
