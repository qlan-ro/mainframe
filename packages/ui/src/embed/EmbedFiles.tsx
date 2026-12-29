import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { PageSurface } from '@/features/chat/PageSurface';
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

/** The phone has no Workspace: a file opens over the whole transcript, and a link in it opens over that. */
export function EmbedFiles() {
  const [files, setFiles] = useState<readonly (OpenFile & { id: number })[]>([]);
  const opened = useRef(0);
  useEffect(
    () =>
      onSurfaceIntent((intent) => {
        if (intent.type !== 'open-file') return;
        const { path, line } = intent;
        setFiles((open) => {
          const top = open[open.length - 1];
          return top?.path === path && top.line === line ? open : [...open, { id: ++opened.current, path, line }];
        });
      }),
    [],
  );
  return files.map(({ id, path, line }) => {
    const dismiss = () => setFiles((open) => open.filter((file) => file.id !== id));
    return (
      <Dialog key={id} open onOpenChange={(open) => !open && dismiss()}>
        <PageSurface page={{ kind: 'file', title: fileName(path), dismiss }} testId="embed-file" description={path}>
          <FileBody path={path} line={line} />
        </PageSurface>
      </Dialog>
    );
  });
}
