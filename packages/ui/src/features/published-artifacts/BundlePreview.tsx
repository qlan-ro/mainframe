import { useMemo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import { DraftPreview } from '@/features/artifact-library/DraftPreview';
import { decodeDraftFile, formatByteSize } from '@/features/artifact-library/draft-files';
import { Choice } from './Fields';
import { sandboxDocument } from './sandbox-document';

const markdownComponents: Components = {
  a: ({ children }) => <span className="underline">{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
};

function MarkdownPreview({ text }: { text: string }) {
  return (
    <div className="aui-md overflow-auto rounded-md border border-border bg-card p-4">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {text}
      </ReactMarkdown>
    </div>
  );
}

function BundleFile({ bundle, file }: { bundle: CloudArtifactBundle; file: CloudArtifactBundle['files'][number] }) {
  const [source, setSource] = useState(false);
  const decoded = useMemo(() => decodeDraftFile(file.path, file.contentBase64), [file]);
  const html = decoded.previewKind === 'html' ? decoded.text : null;
  const document = useMemo(
    () => (html === null ? undefined : sandboxDocument(bundle, file.path, html)),
    [bundle, file.path, html],
  );
  if (decoded.previewKind === 'markdown' && decoded.text !== null) return <MarkdownPreview text={decoded.text} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {document !== undefined && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Scripts and network access disabled</span>
          <Button size="xs" variant="outline" data-testid="published-toggle-source" onClick={() => setSource(!source)}>
            {source ? 'Preview' : 'Source'}
          </Button>
        </div>
      )}
      {document !== undefined && !source ? (
        <iframe
          title={`Preview of ${file.path}`}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={document}
          data-testid="published-html-preview"
          className="min-h-64 w-full flex-1 rounded-md border border-border bg-background"
        />
      ) : (
        <DraftPreview
          file={file}
          decoded={{
            ...decoded,
            previewKind: decoded.previewKind === 'html' ? 'text' : decoded.previewKind,
          }}
        />
      )}
    </div>
  );
}

export function BundlePreview({ bundle }: { bundle: CloudArtifactBundle }) {
  const [path, setPath] = useState('');
  const file = bundle.files.find((item) => item.path === (path || bundle.entrypoint)) ?? bundle.files[0];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        File
        <Choice
          aria-label="File"
          data-testid="published-file"
          value={file?.path ?? ''}
          onChange={(event) => setPath(event.target.value)}
        >
          {bundle.files.map((item) => (
            <option key={item.path} value={item.path}>
              {item.path}
              {item.path === bundle.entrypoint ? ' (entry point)' : ''}
            </option>
          ))}
        </Choice>
      </label>
      {file ? <BundleFile key={file.path} bundle={bundle} file={file} /> : <p>No files in this bundle.</p>}
    </div>
  );
}

export function BundleFiles({ bundle }: { bundle: CloudArtifactBundle }) {
  const sizes = useMemo(
    () => bundle.files.map((file) => formatByteSize(decodeDraftFile(file.path, file.contentBase64).byteLength)),
    [bundle],
  );
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {bundle.files.map((file, index) => (
        <li className="flex justify-between gap-3 px-3 py-1.5" key={file.path}>
          <span className="break-all">
            {file.path}
            {file.path === bundle.entrypoint && <span className="ml-2 text-xs text-muted-foreground">Entry point</span>}
          </span>
          <span className="shrink-0 text-muted-foreground">{sizes[index]}</span>
        </li>
      ))}
    </ul>
  );
}
