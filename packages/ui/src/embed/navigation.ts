import { PREVIEW_DOCUMENTS } from '@qlan-ro/mainframe-client-core/api/html-previews';
import { httpUrl } from '@qlan-ro/mainframe-client-core/embed/bridge';

export function restrictNavigation(endpoint: URL, openLink: (url: string) => void): void {
  const socket = new URL(endpoint);
  socket.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = `connect-src ${endpoint.origin} ${socket.origin}; frame-src ${endpoint.origin}${PREVIEW_DOCUMENTS}`;
  document.head.append(policy);

  const routeLink = (href: string) => {
    const url = httpUrl(href);
    if (url && url.origin !== endpoint.origin) openLink(url.href);
  };
  window.open = (href) => {
    if (href) routeLink(String(href));
    return null;
  };
  const intercept = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!link) return;
    event.preventDefault();
    // A local server's address names the daemon's machine, so its link opens a tunnel first.
    if (event.isTrusted && event.type === 'click' && link.hasAttribute('data-smart-action-port')) return;
    event.stopPropagation();
    if (event.isTrusted) routeLink(link.getAttribute('href') ?? '');
  };
  document.addEventListener('click', intercept, true);
  document.addEventListener('auxclick', intercept, true);
}
