import type { PageViewProps } from '../page-view-props';

/** Stands in until the Electron app can show web pages. It never reports a page, so nothing waits for one. */
export function ElectronPageView({ url }: PageViewProps) {
  return (
    <div
      data-testid="electron-page-view"
      className="absolute inset-0 flex items-center justify-center p-6 text-center text-muted-foreground"
    >
      {url && 'Web pages are not part of the Electron app yet.'}
    </div>
  );
}
