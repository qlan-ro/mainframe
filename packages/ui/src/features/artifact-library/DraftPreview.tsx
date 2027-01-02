import { FadeLabel } from '@/components/ui/fade-label';
import { FileIcon } from 'lucide-react';
import type { ArtifactDraftFile } from '@/lib/api/artifacts';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/ui/code-block';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { documentComponents } from '../editor/MarkdownPreview';
import { type DecodedDraftFile, formatByteSize } from './draft-files';
import { HtmlPreview } from './HtmlPreview';
import type { PageRun } from './RunningPage';

/** The editor preview's document styles. Links and images stay inert: a bundle never reaches the network. */
const markdownComponents: Components = {
  ...documentComponents,
  a: ({ children }) => <span className="underline">{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
};

interface DraftPreviewProps {
  bundle: CloudArtifactBundle;
  file: ArtifactDraftFile;
  decoded: DecodedDraftFile;
  /** Unsaved text override when the user has edited this file locally. */
  editedText?: string;
  /** Runs an HTML page's scripts. Absent unless the person asked for this version. */
  run?: PageRun;
  /** Shows HTML as text. */
  source?: boolean;
}

function numberLines(text: string) {
  let index = -1;
  for (let line = 0; line < 2000; line++) {
    index = text.indexOf('\n', index + 1);
    if (index === -1) return true;
  }
  return false;
}

export function DraftPreview({ bundle, file, decoded, editedText, run, source }: DraftPreviewProps) {
  if (decoded.previewKind === 'image' && decoded.imageMime) {
    return (
      <div
        data-testid="artifact-library-image-preview"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-6"
      >
        <img
          src={`data:${decoded.imageMime};base64,${file.contentBase64}`}
          alt={file.path}
          className="max-h-96 max-w-full rounded border border-border object-contain"
        />
        <p className="text-xs text-muted-foreground">
          {file.path} · {formatByteSize(decoded.byteLength)} · read-only binary image
        </p>
      </div>
    );
  }

  if (decoded.isBinary || decoded.text === null) {
    return (
      <div
        data-testid="artifact-library-binary-preview"
        className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
      >
        <FileIcon className="size-7 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">{file.path}</p>
        <p className="text-xs text-muted-foreground">
          Binary file ({formatByteSize(decoded.byteLength)}). Preview and text editing are disabled to protect file
          contents.
        </p>
      </div>
    );
  }

  const text = editedText ?? decoded.text;

  if (decoded.previewKind === 'markdown') {
    return (
      <div data-testid="artifact-library-markdown-preview" className="min-h-0 flex-1 overflow-auto px-6 py-5">
        <div className="mx-auto mf-editor-selectable max-w-[72ch]">
          <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {text}
          </ReactMarkdown>
        </div>
      </div>
    );
  }

  if (decoded.previewKind === 'html' && !source) {
    return <HtmlPreview bundle={bundle} path={file.path} html={text} run={run} />;
  }

  return (
    <CodeBlock className="min-h-0 flex-1 rounded-none border-0" size="sm" data-testid="artifact-library-text-preview">
      <CodeBlockHeader>
        <CodeBlockTitle>
          <FadeLabel>{file.path}</FadeLabel>
        </CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockActions>
        <CodeBlockCopyButton value={text} data-testid="artifact-library-copy-source" />
      </CodeBlockActions>
      <CodeBlockContent lineNumbers={numberLines(text)}>{text}</CodeBlockContent>
    </CodeBlock>
  );
}
