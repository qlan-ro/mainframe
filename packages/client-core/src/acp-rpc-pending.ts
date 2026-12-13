/** One request's wait for its reply, as `RpcConnection` tracks it. */
export interface PendingEntry {
  resolve: (result: unknown) => void;
  reject: (error: unknown) => void;
  onSuccess?: (result: unknown) => void;
  clearDeadline: () => void;
  /** What the request rejects with when the connection closes first, in place of the generic closed error. */
  closedError?: () => unknown;
}

export interface RequestOptions {
  /** Observes the result before the caller, in the reply's turn: a throw rejects the request. */
  onSuccess?: (result: unknown) => void;
  /** `null` waits for as long as the connection lives: a held `session/prompt` answers only at insertion. */
  deadlineMs?: number | null;
  closedError?: () => unknown;
}

/** A reply that never arrives must not hang `resume()` forever: the caller always leaves its waiting state. */
export const REQUEST_DEADLINE_MS = 30_000;
export const CLOSED_ERROR = { code: -32000, message: 'connection closed' };

export interface ParseableSchema<T> {
  safeParse: (value: unknown) => { success: boolean; data?: T };
}
