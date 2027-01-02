import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { PageStart } from '@/features/page-file/PageStart';
import { useLayoutEffect, useRef } from 'react';
import type { WorkspaceReport } from '@qlan-ro/mainframe-types';
import { useReportHost } from './use-report-host';

interface Props {
  path: string;
  title: string;
  hostUrl: string;
  report: WorkspaceReport;
  onReady: () => void;
  onFailure: () => void;
}

export function WorkspaceReportFrame(props: Props) {
  const hostUrl = useReportHost(props.hostUrl);
  if (!hostUrl) return null;
  return (
    <PageStart
      key={JSON.stringify([props.path, hostUrl])}
      identity={JSON.stringify(['report', getActiveDaemon().id, props.path])}
      onPaused={props.onReady}
      testId="html-preview-frame"
    >
      {(answered) => (
        <ReportSandbox
          {...props}
          hostUrl={hostUrl}
          onReady={() => {
            answered();
            props.onReady();
          }}
        />
      )}
    </PageStart>
  );
}

/** The report in its isolated host. Its network is exactly what `hostUrl` grants: none without a tunnel query. */
function ReportSandbox({ title, hostUrl, report, onReady, onFailure }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const callbacks = useRef({ onReady, onFailure });
  useLayoutEffect(() => {
    callbacks.current = { onReady, onFailure };
  });
  useLayoutEffect(() => {
    const host = frame.current!;
    const channel = new MessageChannel();
    const port = channel.port1;
    let sent = false;
    function finish(ready: boolean) {
      clearTimeout(timer);
      port.onmessage = null;
      port.close();
      if (ready) callbacks.current.onReady();
      else callbacks.current.onFailure();
    }
    const timer = setTimeout(() => finish(false), 15_000);
    port.onmessage = ({ data }) => {
      if (!sent && data === 'connected') {
        sent = true;
        port.postMessage(report);
      } else {
        finish(sent && data === 'ready');
      }
    };
    // Only the empty channel crosses the opaque origin. The report stays on its private port.
    const connect = () =>
      host.contentWindow?.postMessage('workspace-report', { targetOrigin: '*', transfer: [channel.port2] });
    host.addEventListener('load', connect, { once: true });
    return () => {
      host.removeEventListener('load', connect);
      clearTimeout(timer);
      port.onmessage = null;
      port.close();
      channel.port2.close();
    };
  }, [report, hostUrl]);

  return (
    <iframe
      ref={frame}
      data-testid="html-preview-frame"
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      src={hostUrl}
      className="size-full border-0 scheme-light [background-color:Canvas]"
    />
  );
}
