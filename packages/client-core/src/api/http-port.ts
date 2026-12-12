export interface ClientAbortSignal {
  readonly aborted: boolean;
}

export interface ClientRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: ClientAbortSignal;
  cache?: 'no-store';
  redirect?: 'error';
  referrerPolicy?: 'no-referrer';
}

export interface ClientResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export type ClientFetch = (url: string, init: ClientRequestInit) => Promise<ClientResponse>;
export type CreateQuery = (init?: Record<string, string>) => {
  set(key: string, value: string): void;
  toString(): string;
};
