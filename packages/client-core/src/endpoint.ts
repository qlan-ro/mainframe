export interface ClientSocket {
  readonly readyState?: number;
  /** Set to 'arraybuffer' on open when supported so binary history arrives as ArrayBuffer. */
  binaryType?: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((event?: { message?: string }) => void) | null;
  send(data: string): void;
  close(): void;
}

export type ClientSocketFactory = (url: string) => ClientSocket;

export interface ClientEndpoint {
  getBaseUrl(): string;
  getToken(): string | null;
  createSocket: ClientSocketFactory;
}

export function acpSocketUrl(baseUrl: string, profile: string, token: string | null): string {
  const url = new URL(`/acp/${encodeURIComponent(profile)}`, baseUrl.replace(/^http/, 'ws'));
  if (token) url.searchParams.set('token', token);
  return url.href;
}
