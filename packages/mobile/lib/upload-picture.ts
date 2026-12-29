import type { UploadedAttachment } from '@qlan-ro/mainframe-client-core/api/attachments';
import { getActiveDaemonTarget } from './auth';

export interface Picture {
  name: string;
  mediaType: string;
  base64: string;
}

/** A connection that moves nothing for this long is given up. */
const STALLED_MS = 60_000;

function idOf(response: string): string | undefined {
  try {
    const body = JSON.parse(response) as { data?: { attachments?: Pick<UploadedAttachment, 'id'>[] } };
    return body.data?.attachments?.[0]?.id;
  } catch {
    return undefined;
  }
}

/** Sends one picture to a chat's files and resolves to its id. An XHR, because `fetch` does not say how far it is. */
export async function uploadPicture(
  chatId: string,
  { name, mediaType, base64 }: Picture,
  onPart: (part: number) => void,
  signal: AbortSignal,
): Promise<string> {
  const { baseUrl, token } = await getActiveDaemonTarget();
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Removed'));
    const xhr = new XMLHttpRequest();
    let stalled: ReturnType<typeof setTimeout> | undefined;
    const moved = () => {
      clearTimeout(stalled);
      stalled = setTimeout(() => xhr.abort(), STALLED_MS);
    };
    xhr.upload.onprogress = ({ loaded, total }) => {
      moved();
      if (total > 0) onPart(Math.min(1, loaded / total));
    };
    xhr.onloadend = () => {
      clearTimeout(stalled);
      const id = xhr.status >= 200 && xhr.status < 300 ? idOf(xhr.responseText) : undefined;
      if (id) resolve(id);
      else reject(new Error(`Picture not uploaded (${xhr.status})`));
    };
    signal.addEventListener('abort', () => xhr.abort());
    xhr.open('POST', `${baseUrl}/api/chats/${encodeURIComponent(chatId)}/attachments`);
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    moved();
    xhr.send(JSON.stringify({ attachments: [{ name, mediaType, data: base64 }] }));
  });
}
