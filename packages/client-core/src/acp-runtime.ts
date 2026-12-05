export interface AcpClock {
  schedule(callback: () => void, delayMs: number): () => void;
}

export interface AcpReplayRuntime {
  decodeBase64(data: string): Uint8Array;
  warn(message: string): void;
}

export interface AcpBinaryRuntime {
  decodeId(bytes: Uint8Array): string;
  inflate(bytes: Uint8Array): Promise<string>;
}

export interface AcpRuntime extends AcpClock, AcpReplayRuntime {
  reportListenerFailure(message: string, error: unknown): void;
  socketErrorMessage?(event?: { message?: string }): string | undefined;
  binary?: AcpBinaryRuntime;
  formatRpcError?(error: { code: number; message: string; data?: unknown }): unknown;
}
