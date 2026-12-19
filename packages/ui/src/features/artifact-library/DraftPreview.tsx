import { useMemo, useState } from 'react';
import { CodeIcon, EyeIcon, FileIcon, ShieldAlertIcon } from 'lucide-react';
import type { ArtifactDraftFile } from '@/lib/api/artifacts';
import { Button } from '@/components/ui/button';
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
import { sandboxDocument } from '../published-artifacts/sandbox-document';
import { type DecodedDraftFile, formatByteSize } from './draft-files';

const markdownComponents: Components = {
  a: ({ children }) => <span className="underline">{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
};

interface DraftPreviewProps {
  bundle: CloudArtifactBundle;
  file: ArtifactDraftFile;
  decoded: DecodedDraftFile;
  /** Unsaved text override when the user has edited this file locally. */
  editedText?: string;
}

function HtmlSandboxedPreview({ bundle, path, html }: { bundle: CloudArtifactBundle; path: string; html: string }) {
  const preview = useMemo(() => sandboxDocument(bundle, path, html), [bundle, path, html]);
  const [showSource, setShowSource] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="artifact-library-html-preview">
      <div className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <ShieldAlertIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">Scripts and network access disabled</span>
        </span>
        <Button
          size="xs"
          variant="ghost"
          data-testid="artifact-library-html-toggle-source"
          onClick={() => setShowSource((prev) => !prev)}
        >
          {showSource ? <EyeIcon className="size-3" /> : <CodeIcon className="size-3" />}
          {showSource ? 'Preview' : 'Source'}
        </Button>
      </div>
      {showSource ? (
        <CodeBlock className="min-h-0 flex-1" size="sm">
          <CodeBlockHeader>
            <CodeBlockTitle>{path}</CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockActions>
            <CodeBlockCopyButton value={html} data-testid="artifact-library-copy-source" />
          </CodeBlockActions>
          <CodeBlockContent lineNumbers>{html}</CodeBlockContent>
        </CodeBlock>
      ) : (
        <div className="min-h-64 flex-1 overflow-hidden rounded-md border border-border bg-card">
          <iframe
            data-testid="artifact-library-html-iframe"
            title={`Preview of ${path}`}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={preview}
            className="block h-full min-h-64 w-full border-0 bg-background"
          />
        </div>
      )}
    </div>
  );
}

export function DraftPreview({ bundle, file, decoded, editedText }: DraftPreviewProps) {
  if (decoded.previewKind === 'image' && decoded.imageMime) {
    return (
      <div
        data-testid="artifact-library-image-preview"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto rounded-md border border-border bg-card p-6"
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
        className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-border bg-card p-6 text-center"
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
      <div
        data-testid="artifact-library-markdown-preview"
        className="aui-md min-h-0 flex-1 overflow-auto rounded-md border border-border bg-card p-5"
      >
        <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={markdownComponents}>
          {text}
        </ReactMarkdown>
      </div>
    );
  }

  if (decoded.previewKind === 'html') {
    return <HtmlSandboxedPreview bundle={bundle} path={file.path} html={text} />;
  }

  return (
    <CodeBlock className="min-h-0 flex-1" size="sm" data-testid="artifact-library-text-preview">
      <CodeBlockHeader>
        <CodeBlockTitle>{file.path}</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockActions>
        <CodeBlockCopyButton value={text} data-testid="artifact-library-copy-source" />
      </CodeBlockActions>
      <CodeBlockContent lineNumbers>{text}</CodeBlockContent>
    </CodeBlock>
  );
}
