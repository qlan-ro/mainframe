import { useState } from 'react';
import { PreviewLoading } from '@/features/url-tab/PreviewLoading';
import { WorkspaceDocument } from '@/features/url-tab/WorkspaceDocument';
import { cn } from '@/lib/utils';
import { ZoomableImage } from '../parts/ZoomableImage';
import { fileName } from './mentioned-files';
import type { ChatFile } from './use-chat-file';

interface Props {
  path: string;
  file: ChatFile;
  /** It has the screen to itself. */
  full?: boolean;
  onFailure: () => void;
}

/** A page fills the box it is given; an image keeps its size up to that. */
export function ChatFileView({ path, file, full = false, onFailure }: Props) {
  const [ready, setReady] = useState(false);
  const title = fileName(path);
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
      {!ready && <PreviewLoading />}
    </div>
  );
}
