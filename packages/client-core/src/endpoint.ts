export interface ClientSocket {
  binaryType?: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export type ClientSocketFactory = (url: string) => ClientSocket;

export interface ClientEndpoint {
  readonly baseUrl: string;
  getToken(): string | null;
  createSocket: ClientSocketFactory;
}
