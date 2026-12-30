import { getHost } from '@/lib/host';

/** A banner of the system, for when Mainframe is not in front. */
export function raiseBanner(...banner: Parameters<ReturnType<typeof getHost>['notify']>): void {
  getHost()
    .notify(...banner)
    .catch((error: unknown) => console.warn('[banners] notify failed', error));
}

const attention = new Map<string, number>();
const keyOf = (workerId: string, chatId: string) => JSON.stringify([workerId, chatId]);

/** A banner an agent asked for itself. */
export function tellAttention(workerId: string, chatId: string, title: string, body: string): void {
  attention.set(keyOf(workerId, chatId), Date.now());
  raiseBanner(title, body, { workerId, chatId });
}

/** When an agent of this chat last raised a banner itself. */
export const attentionAt = (workerId: string, chatId: string): number | undefined =>
  attention.get(keyOf(workerId, chatId));
