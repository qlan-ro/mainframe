/**
 * Confirm bridge — the app's single boolean-confirm mechanism: a zustand store
 * that lets any action hook await a yes/no dialog without coupling to React
 * rendering, and without the browser-native dialogs the Tauri webview never
 * renders.
 *
 * `requestConfirm(opts)` returns a Promise<boolean> that resolves when the user
 * accepts or cancels the ConfirmDialog `ConfirmDialogHost` mounts at the app
 * root. Only one dialog is ever visible. A second call displaces a question
 * nobody has answered (resolves it false), and waits for one whose action has
 * started, so its result or its reason for failing is still seen.
 */
import { create } from 'zustand';

export interface ConfirmRequest {
  title: string;
  name?: string;
  body?: string;
  anchor?: HTMLElement | null;
  pendingLabel?: string;
  action?: () => Promise<unknown>;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Testid root for the rendered dialog; the host defaults it to `confirm-dialog`. */
  testid?: string;
}

interface ConfirmBridgeState {
  pending: ConfirmRequest | null;
  request: (opts: ConfirmRequest) => Promise<boolean>;
  /** The pending question's action has started: later questions wait until it is answered. */
  start: () => void;
  resolve: (ok: boolean) => void;
}

interface Asked {
  request: ConfirmRequest;
  answer: (ok: boolean) => void;
  started?: boolean;
}

let current: Asked | null = null;
let waiting: Asked[] = [];

export const useConfirmBridge = create<ConfirmBridgeState>((set, get) => {
  function show(next: Asked | null) {
    current = next;
    set({ pending: next?.request ?? null });
  }
  return {
    pending: null,
    request: (opts) =>
      new Promise<boolean>((answer) => {
        const asked = { request: { ...opts }, answer };
        if (get().pending && current?.started) {
          waiting = [...waiting, asked];
          return;
        }
        const displaced = current;
        show(asked);
        displaced?.answer(false);
      }),
    start: () => {
      if (current) current.started = true;
    },
    resolve: (ok) => {
      const answered = current;
      if (!get().pending || !answered) return;
      const [next = null, ...rest] = waiting;
      waiting = rest;
      show(next);
      answered.answer(ok);
    },
  };
});

/** Thin wrapper action hooks call. Resolves with the user's boolean choice. */
export const requestConfirm = (opts: ConfirmRequest): Promise<boolean> => useConfirmBridge.getState().request(opts);
