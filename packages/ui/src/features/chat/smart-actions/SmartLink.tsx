/**
 * The `a` override: a file in the workspace editor, a footnote in its own
 * reply, a local server through the daemon's tunnel when it is remote, and a
 * web page for everything else.
 *
 * The file-reference branch runs unconditionally:
 * `parseFileHref` is the same classifier the markdown sanitiser already used
 * to let the href through, and `FileRefLink` only uses provider-less hooks,
 * so this dispatcher stays safe in every surface that renders markdown.
 *
 * A local server's address names the daemon's machine wherever it is written
 * (a reply, a prompt, a plan, a fetched page), so that branch needs only a
 * daemon to open it through: `useKnownDaemonPort()` is null on the surfaces
 * that render markdown without one. Text from another worker names that
 * worker's files and servers, so there both are plain text.
 */
import { useContext, type AnchorHTMLAttributes, type ReactElement } from 'react';
import { classifyLocalhostUrl, isTunnelEligiblePort } from '@qlan-ro/mainframe-types';
import { parseSessionLink } from '@qlan-ro/mainframe-client-core/api/session-link';
import { parseFileHref } from '@/lib/files/file-href';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useTunnelDaemonPort } from '@/store/port-tunnels';
import { OPEN_ARTIFACT, parseArtifactLink } from '../../published-artifacts/artifact-link';
import { FileRefLink } from '../parts/FileRefLink';
import { FromAnotherWorker } from '../links/another-worker';
import { FootnoteLink } from '../links/FootnoteLink';
import { InertLink } from '../links/InertLink';
import { LocalServerLink } from '../links/LocalServerLink';
import { SessionPlaceLink } from '../links/SessionPlaceLink';
import { WebLink } from '../links/WebLink';

interface LocalhostLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  port: number;
  daemonPort: number;
}

function LocalhostLink({ href, port, daemonPort, ...props }: LocalhostLinkProps): ReactElement {
  // The daemon's own port comes from the daemon itself: a remote daemon is
  // reached through a portless tunnel URL, so the local fallback would offer a
  // tunnel the route then rejects.
  const seededDaemonPort = useTunnelDaemonPort();
  if (!isTunnelEligiblePort(port, seededDaemonPort ?? daemonPort)) return <WebLink href={href} {...props} />;
  return <LocalServerLink href={href} port={port} {...props} />;
}

export function SmartLink({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>): ReactElement {
  const daemonPort = useKnownDaemonPort();
  const elsewhere = useContext(FromAnotherWorker);
  if (!href) return <WebLink {...props} />;
  if (href.startsWith('#')) return <FootnoteLink href={href} {...props} />;

  if (parseArtifactLink(href))
    return (
      <a
        {...props}
        href={href}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          window.dispatchEvent(new CustomEvent(OPEN_ARTIFACT, { detail: href }));
        }}
      />
    );
  const place = parseSessionLink(href);
  if (place && elsewhere) return <>{props.children}</>;
  if (place) return <SessionPlaceLink {...props} href={href} place={place} />;
  const fileTarget = parseFileHref(href);
  const localhost = classifyLocalhostUrl(href);
  if (elsewhere && (fileTarget || localhost)) return <InertLink href={href} {...props} />;
  if (fileTarget) return <FileRefLink href={href} fileTarget={fileTarget} {...props} />;

  return localhost && daemonPort !== null ? (
    <LocalhostLink href={href} port={localhost.port} daemonPort={daemonPort} {...props} />
  ) : (
    <WebLink href={href} {...props} />
  );
}
