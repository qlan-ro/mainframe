import { getHost } from '@/lib/host';

type Banner = Parameters<ReturnType<typeof getHost>['notify']>;

async function show(...banner: Banner): Promise<boolean> {
  try {
    return await getHost().notify(...banner);
  } catch (error) {
    console.warn('[banners] notify failed', error);
    return false;
  }
}

/** A banner of the system, for when Mainframe is not in front. */
export function raiseBanner(...banner: Banner): void {
  void show(...banner);
}

const attention = new Map<string, number>();
const keyOf = (workerId: string, chatId: string) => JSON.stringify([workerId, chatId]);

/** A banner an agent asked for itself. */
export async function tellAttention(workerId: string, chatId: string, title: string, body: string): Promise<void> {
  const at = Date.now();
  if (await show(title, body, { workerId, chatId })) attention.set(keyOf(workerId, chatId), at);
}

/** When an agent of this chat last raised a banner itself that was shown. */
export const attentionAt = (workerId: string, chatId: string): number | undefined =>
  attention.get(keyOf(workerId, chatId));
