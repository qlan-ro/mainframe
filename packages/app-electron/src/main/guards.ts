import type { Session, WebContents } from 'electron';
import { isAppAddress } from './address';
import { log } from './log';

/** Copying. Everything else, such as the microphone, comes with the part that needs it. */
const PERMISSIONS = new Set(['clipboard-sanitized-write']);

/** For every page of the app, whatever created it. Links reach the system through `openExternal` only. */
export function guardPage(contents: WebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('will-frame-navigate', (event) => {
    // A frame may show a daemon's preview, as the content policy says. The app itself belongs to the top frame.
    if (event.isMainFrame === isAppAddress(event.url)) return;
    event.preventDefault();
    log('warn', 'guards', 'refused to leave the page', { mainFrame: event.isMainFrame });
  });
  contents.on('will-redirect', (event) => {
    if (event.isMainFrame !== isAppAddress(event.url)) event.preventDefault();
  });
}

export function guardSession(session: Session): void {
  session.setPermissionRequestHandler((_contents, permission, answer, { isMainFrame, requestingUrl }) =>
    answer(PERMISSIONS.has(permission) && isMainFrame && isAppAddress(requestingUrl)),
  );
  session.setPermissionCheckHandler(
    (_contents, permission, origin, { isMainFrame }) =>
      PERMISSIONS.has(permission) && isMainFrame && isAppAddress(origin),
  );
  session.setDevicePermissionHandler(() => false);
  session.on('will-download', (event) => event.preventDefault());
}
