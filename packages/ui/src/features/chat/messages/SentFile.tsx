import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { AttachmentTrigger } from '@/components/ui/attachment';
import { Dialog, DialogTitle, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { getAttachment, type LoadedAttachment } from '@/lib/api/attachments';
import { useTranscriptScope } from './turn/transcript-scope';

function FileContents({ file }: { file: LoadedAttachment }) {
  const [url, setUrl] = useState('');
  const pdf = file.mediaType === 'application/pdf' || /\.pdf$/i.test(file.name);
  const [bytes] = useState(() => Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)));
  useEffect(() => {
    if (!pdf && !bytes.includes(0)) return;
    const src = URL.createObjectURL(new Blob([bytes], { type: pdf ? 'application/pdf' : 'application/octet-stream' }));
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [bytes, pdf]);
  if (pdf) return url && <embed src={url} type="application/pdf" aria-label={file.name} className="h-[65vh] w-full" />;
  if (bytes.includes(0))
    return (
      <a
        data-testid="chat-attachment-download"
        className="mf-link focus-visible:focus-line"
        href={url}
        download={file.name}
      >
        Download file
      </a>
    );
  return (
    <pre className="max-h-[65vh] overflow-auto text-xs whitespace-pre-wrap wrap-anywhere">
      {new TextDecoder().decode(bytes)}
    </pre>
  );
}

function LoadFile({ id }: { id: string }) {
  const port = useKnownDaemonPort();
  const remote = useAuiState((s) => s.threadListItem?.remoteId);
  const side = useSideChatScope();
  const scope = useTranscriptScope();
  const chatId = scope.chatId ?? side?.sideChatId ?? remote;
  const [result, setResult] = useState<LoadedAttachment | 'failed'>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    if (port == null || !chatId) return;
    void getAttachment(port, chatId, id).then(
      (file) => {
        if (active) setResult(file);
      },
      () => {
        if (active) setResult('failed');
      },
    );
    return () => {
      active = false;
    };
  }, [port, chatId, id, attempt]);
  const retry = () => {
    setResult(undefined);
    setAttempt(attempt + 1);
  };
  if (!chatId || port == null) return <StateRow state="empty" message="This session isn’t available" />;
  if (result === 'failed')
    return (
      <StateRow
        state="failed"
        message="Couldn’t load the file"
        reason="The worker didn’t send it"
        onRetry={retry}
        testId="chat-attachment-retry"
      />
    );
  if (!result)
    return <StateRow state="loading" message="Loading the file…" onRetry={retry} testId="chat-attachment-retry" />;
  return <FileContents file={result} />;
}

export function SentFile({ id, name }: { id: string; name: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <AttachmentTrigger data-testid={`chat-open-attachment-${id}`} aria-label={`Open ${name}`} />
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="min-w-0 sm:max-w-3xl">
        <DialogTitle fade className="pr-8">
          {name}
        </DialogTitle>
        <LoadFile id={id} />
      </DialogContent>
    </Dialog>
  );
}
