import { useMemo, useState } from 'react';
import { PREVIEW_DOCUMENTS } from '@qlan-ro/mainframe-client-core/api/html-previews';
import type { CloudArtifactBundle } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { apiBase } from '@/lib/api/http';
import { sandboxDocument } from '../published-artifacts/sandbox-document';
import { ReportSandbox } from '../url-tab/WorkspaceReportFrame';
import { desktopPreviewHtml } from '../url-tab/workspace-html-styles';
import { interactiveReport } from './interactive-report';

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

/** Runs the page's scripts in the app's report host, with no network, storage or access to the app. */
function RunningPage({ bundle, path, html }: Props) {
  const [report] = useState(() => interactiveReport(bundle, path, html));
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (state === 'failed')
    return (
      <div role="alert" className="grid size-full place-content-center justify-items-center gap-2 p-4 text-sm">
        <p>This page couldn’t run.</p>
        <Button size="xs" variant="outline" data-testid="artifact-run-retry" onClick={() => setState('loading')}>
          Try again
        </Button>
      </div>
    );
  return (
    <div className="relative size-full">
      <ReportSandbox
        title={`Interactive preview of ${path}`}
        hostUrl={apiBase() + PREVIEW_DOCUMENTS + 'workspace/host'}
        report={report}
        onReady={() => setState('ready')}
        onFailure={() => setState('failed')}
      />
      {state === 'loading' && (
        <div
          role="status"
          className="absolute inset-0 flex items-center justify-center gap-2 bg-background text-sm text-muted-foreground"
        >
          <Spinner />
          Starting the page…
        </div>
      )}
    </div>
  );
}

export function HtmlPreview({ interactive, ...page }: Props & { interactive: boolean }) {
  return (
    <div className="min-h-64 flex-1 overflow-hidden" data-testid="artifact-library-html-preview">
      {interactive ? <RunningPage key={page.path + '\n' + page.html} {...page} /> : <StillPage {...page} />}
    </div>
  );
}
