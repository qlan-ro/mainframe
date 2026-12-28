import { useState } from 'react';
import { CenteredState } from '@/features/shared/CenteredState';
import { WorkspaceDocument } from '@/features/url-tab/WorkspaceDocument';
import { cn } from '@/lib/utils';
import { ZoomableImage } from '../parts/ZoomableImage';
import { ChatFileText } from './ChatFileText';
import { fileName } from './mentioned-files';
import type { ChatFile } from './use-chat-file';

interface Props {
  path: string;
  file: ChatFile;
  /** It has the screen to itself. */
  full?: boolean;
  /** The zero-based line to show first, in a text file. */
  line?: number;
  onFailure: () => void;
}

/** A page fills the box it is given; an image keeps its size up to that. */
export function ChatFileView({ path, file, full = false, line, onFailure }: Props) {
  const [ready, setReady] = useState(false);
  const title = fileName(path);
  if ('text' in file) return <ChatFileText path={path} text={file.text} line={line} />;
  if ('image' in file)
    return (
      <div className="grid size-full place-items-center p-2">
        <ZoomableImage
          src={file.image}
          alt={title}
          className={cn('max-w-full object-contain', full ? 'max-h-[85dvh]' : 'max-h-100')}
          onError={onFailure}
        />
      </div>
    );
  return (
    <div className="relative size-full">
      <WorkspaceDocument document={file.document} title={title} onReady={() => setReady(true)} onFailure={onFailure} />
      {!ready && (
        <div className="absolute inset-0 flex bg-background">
          <CenteredState state="loading" message="Loading the file…" onRetry={null} />
        </div>
      )}
    </div>
  );
}
