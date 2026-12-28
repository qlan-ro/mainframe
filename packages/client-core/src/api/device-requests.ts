import type { createHttpClient } from './http';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export interface NotificationAnswer {
  workerId: string;
  chatId: string;
  requestId: string;
  action: 'allow-once' | 'reject';
  /** The command the notification showed. The worker refuses the answer if it asks for another. */
  command?: string;
}

/** What a paired phone's notifications say of requests, and the answers given on them. */
export function createDeviceRequestsApi(http: Http) {
  const base = () => `${http.apiBase()}/api/device`;
  const previews = () => `${base()}/request-previews`;
  return {
    previews: () => http.request<{ enabled: boolean }>('GET', previews()),
    setPreviews: (enabled: boolean) => http.request<{ enabled: boolean }>('PUT', previews(), { enabled }),
    answer: (answer: NotificationAnswer) => http.requestEmpty('POST', `${base()}/request-answer`, answer),
  };
}
