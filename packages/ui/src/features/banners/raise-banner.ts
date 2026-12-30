import { getHost } from '@/lib/host';

/** A banner of the system, for when Mainframe is not in front. */
export function raiseBanner(...banner: Parameters<ReturnType<typeof getHost>['notify']>): void {
  getHost()
    .notify(...banner)
    .catch((error: unknown) => console.warn('[banners] notify failed', error));
}
