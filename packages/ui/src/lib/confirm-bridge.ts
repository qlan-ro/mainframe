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
 *
 * A question belongs to the worker that was active when it was asked. Leaving
 * that worker resolves it false, also while its action runs: put what follows a
 * success after the promise, where a late result can't reach the next worker.
 */
import { create } from 'zustand';
import { getActiveDaemon, subscribeActiveDaemon } from './daemon/active-daemon';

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
  /**
   * The active worker it is about, read before anything was awaited; the one active now by default.
   * Null for the app itself and for an action that names its own worker: it stays open through a switch.
   */
  worker?: string | null;
}

interface ConfirmBridgeState {
  pending: ConfirmRequest | null;
  request: (opts: ConfirmRequest) => Promise<boolean>;
  /** Call it before each attempt. False when the question is closed; otherwise later ones wait until it is answered. */
  start: (question: ConfirmRequest | null) => boolean;
  resolve: (ok: boolean) => void;
}

interface Asked {
  request: ConfirmRequest;
  worker: string | null;
  answer: (ok: boolean) => void;
  started?: boolean;
}

let current: Asked | null = null;
let waiting: Asked[] = [];

const reachesWorker = ({ worker }: Asked) => worker === null || worker === getActiveDaemon().id;

export const useConfirmBridge = create<ConfirmBridgeState>((set, get) => {
  function show(next: Asked | null) {
    current = next;
    set({ pending: next?.request ?? null });
  }
  function showNext() {
    const [next = null, ...rest] = waiting;
    waiting = rest;
    show(next);
  }
  subscribeActiveDaemon(() => {
    const left = [...(current ? [current] : []), ...waiting].filter((asked) => !reachesWorker(asked));
    waiting = waiting.filter(reachesWorker);
    if (current && !reachesWorker(current)) showNext();
    for (const { answer } of left) answer(false);
  });
  return {
    pending: null,
    request: ({ worker = getActiveDaemon().id, ...request }) =>
      new Promise<boolean>((answer) => {
        const asked = { request, worker, answer };
        if (!reachesWorker(asked)) return answer(false);
        if (get().pending && current?.started) {
          waiting = [...waiting, asked];
          return;
        }
        const displaced = current;
        show(asked);
        displaced?.answer(false);
      }),
    start: (question) => {
      if (!current || current.request !== question || !reachesWorker(current)) return false;
      current.started = true;
      return true;
    },
    resolve: (ok) => {
      const answered = current;
      if (!get().pending || !answered) return;
      showNext();
      answered.answer(ok);
    },
  };
});

/** Thin wrapper action hooks call. Resolves with the user's boolean choice. */
export const requestConfirm = (opts: ConfirmRequest): Promise<boolean> => useConfirmBridge.getState().request(opts);
