import type { WorkspaceHtmlPreview } from '@qlan-ro/mainframe-types';
import { WorkspaceReportFrame } from './WorkspaceReportFrame';

interface Props {
  document: WorkspaceHtmlPreview;
  title: string;
  onReady: () => void;
  onFailure: () => void;
}

/** A saved HTML file in its sandbox: with its scripts when it has any, as a still page otherwise. */
export function WorkspaceDocument({ document, title, onReady, onFailure }: Props) {
  if ('report' in document)
    return (
      <WorkspaceReportFrame
        title={title}
        path={document.absolutePath}
        report={document.report}
        hostUrl={document.hostUrl}
        onReady={onReady}
        onFailure={onFailure}
      />
    );
  return (
    <iframe
      data-testid="html-preview-frame"
      title={title}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={document.srcDoc}
      onLoad={onReady}
      className="size-full border-0 scheme-light [background-color:Canvas]"
    />
  );
}
