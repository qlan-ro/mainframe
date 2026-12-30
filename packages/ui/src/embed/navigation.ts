import { parseArtifactLink } from '@qlan-ro/mainframe-client-core/api/artifact-link';
import { PREVIEW_DOCUMENTS } from '@qlan-ro/mainframe-client-core/api/html-previews';
import { httpUrl } from '@qlan-ro/mainframe-client-core/embed/bridge';

function reachable(endpoint: URL): string {
  const socket = new URL(endpoint);
  socket.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
  return `connect-src ${endpoint.origin} ${socket.origin}; frame-src ${endpoint.origin}${PREVIEW_DOCUMENTS}`;
}

/** Without an endpoint the page reaches nothing. */
export function restrictNavigation(endpoint: URL | null, openLink: (url: string) => void): void {
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = endpoint ? reachable(endpoint) : "connect-src 'none'; frame-src 'none'";
  document.head.append(policy);

  const routeLink = (href: string) => {
    if (/^mailto:/i.test(href) || parseArtifactLink(href)) return openLink(href);
    const url = httpUrl(href);
    if (url && url.origin !== endpoint?.origin) openLink(url.href);
  };
  window.open = (href) => {
    if (href) routeLink(String(href));
    return null;
  };
  const intercept = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!link) return;
    event.preventDefault();
    // The transcript opens its own links: a tunnel first, a file over the page, or nothing after a hold.
    if (event.isTrusted && event.type === 'click' && link.hasAttribute('data-chat-link')) return;
    event.stopPropagation();
    if (event.isTrusted) routeLink(link.getAttribute('href') ?? '');
  };
  document.addEventListener('click', intercept, true);
  document.addEventListener('auxclick', intercept, true);
}
