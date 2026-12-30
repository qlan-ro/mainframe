import type { TerminalHandle, TerminalHandlers } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { getCachedTerminal, getOrCreate, disposeCachedTerminal } from './terminal-cache';
import { PROCESS_EXITED } from './terminal-cache-lifecycle';

export interface CreateTerminalSessionOpts {
  cwd: string;
  cols: number;
  rows: number;
  /** Stands at the prompt when the shell is ready. */
  typed?: string;
}

export interface TerminalSession {
  id: string;
  title: string;
}

/**
 * Build the xterm + PTY for a new terminal and wire output both ways.
 * Knows nothing about the layout store. On PTY-create failure it disposes the
 * already-inserted cache entry so no orphan xterm remains, then re-throws.
 */
export async function createTerminalSession(opts: CreateTerminalSessionOpts): Promise<TerminalSession> {
  const id = await attachTerminal((id, handlers) =>
    getHost().terminal.create({ id, cwd: opts.cwd, cols: opts.cols, rows: opts.rows }, handlers),
  );
  if (opts.typed) typeAtPrompt(id, opts.typed);
  return { id, title: 'Terminal' };
}

const PROMPT_SETTLES_MS = 150;
const PROMPT_LIMIT_MS = 3000;

/** Waits until the shell has drawn its prompt: what is typed before that shows twice. */
function typeAtPrompt(id: string, text: string): void {
  const cached = getCachedTerminal(id);
  if (!cached) return;
  let settled: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(settled);
    clearTimeout(limit);
    output.dispose();
  };
  const type = () => {
    stop();
    cached.term.input(text);
  };
  const limit = setTimeout(type, PROMPT_LIMIT_MS);
  const output = cached.term.onWriteParsed(() => {
    clearTimeout(settled);
    settled = setTimeout(type, PROMPT_SETTLES_MS);
  });
  cached.disposers.push(stop);
}

/** Wires a new cached xterm to a PTY that `open` starts, and returns its id. */
export async function attachTerminal(
  open: (id: string, handlers: TerminalHandlers) => Promise<TerminalHandle>,
  onExit?: () => void,
): Promise<string> {
  const id = `term-${crypto.randomUUID().slice(0, 8)}`;
  const cached = getOrCreate(id);

  // One decoder PER session, captured in this session's onData closure (M3).
  // A shared module-scope decoder with { stream: true } interleaves partial
  // multibyte state across terminals and corrupts split UTF-8 codepoints — the
  // exact bug the raw-Channel transport was chosen to prevent. Per-session
  // streaming state keeps each terminal's bytes independent.
  const decoder = new TextDecoder();

  try {
    const handle = await open(id, {
      onData: (bytes) => cached.term.write(decoder.decode(bytes, { stream: true })),
      onExit: () => {
        cached.term.write(PROCESS_EXITED);
        onExit?.();
      },
    });

    // Wire the xterm → PTY direction now that the handle exists. These
    // disposables tear down when the tab/pane is closed.
    const onData = cached.term.onData((data: string) => {
      void handle.write(data).catch((e) => console.warn('[terminal] write failed', e));
    });
    const onResize = cached.term.onResize(({ cols, rows }: { cols: number; rows: number }) => {
      void handle.resize(cols, rows).catch((e) => console.warn('[terminal] resize failed', e));
    });

    // Wrap async PTY teardowns as void-returning disposers so the disposers
    // array stays () => void and fire-and-forget rejections are logged, not swallowed.
    cached.disposers.push(
      () => onData.dispose(),
      () => onResize.dispose(),
      () => {
        void handle.kill().catch((e) => console.warn('[terminal] kill failed', e));
      },
    );

    return id;
  } catch (err) {
    disposeCachedTerminal(id);
    throw err;
  }
}
