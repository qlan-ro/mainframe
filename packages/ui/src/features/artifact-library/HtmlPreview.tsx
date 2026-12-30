import { useMemo } from 'react';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { sandboxDocument } from '../published-artifacts/sandbox-document';
import { desktopPreviewHtml } from '../url-tab/workspace-html-styles';
import { type PageRun, RunningPage } from './RunningPage';

interface Props {
  bundle: CloudArtifactBundle;
  path: string;
  html: string;
}

function StillPage({ bundle, path, html }: Props) {
  const page = useMemo(() => desktopPreviewHtml(sandboxDocument(bundle, path, html)), [bundle, path, html]);
  return (
    <iframe
      data-testid="artifact-library-html-iframe"
      title={`Preview of ${path}`}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={page}
      className="block size-full border-0 scheme-light [background-color:Canvas]"
    />
  );
}

/** Still until the person asks to run it: `run` names the version whose scripts may start. */
export function HtmlPreview({ run, ...page }: Props & { run?: PageRun }) {
  return (
    <div className="min-h-64 flex-1 overflow-hidden" data-testid="artifact-library-html-preview">
      {run ? (
        <RunningPage key={JSON.stringify([run.target, page.path])} run={run} path={page.path} />
      ) : (
        <StillPage {...page} />
      )}
    </div>
  );
}
