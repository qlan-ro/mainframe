import type { Terminal } from '@xterm/xterm';
import type { RefObject } from 'react';
import type { launchTerminal } from '@/lib/api/launch';

/** The daemon takes 65,536 bytes at once, and a character is at most three per unit. */
const PIECE = 16_384;

/** What was typed or pasted and the program has not taken, and the run it was meant for. */
export interface TypedInput {
  run?: string;
  data: string;
}

/** Up to one piece from the start, without cutting a character in two. */
function firstPiece(data: string): string {
  const last = data.charCodeAt(PIECE - 1);
  const cuts = data.length > PIECE && last >= 0xd800 && last <= 0xdbff;
  return data.slice(0, cuts ? PIECE - 1 : PIECE);
}

const PASTE_MARKS = new RegExp(String.raw`${String.fromCharCode(27)}\[20[01]~`, 'g');

/** Text worth giving back. A single key is not. */
export function leftoverText({ data }: TypedInput): string {
  const text = data.replace(PASTE_MARKS, '').replace(/\r/g, '\n');
  return text.length > 1 && !text.startsWith(String.fromCharCode(27)) ? text : '';
}

interface Connection {
  term: Terminal;
  api: ReturnType<typeof launchTerminal>;
  typed: TypedInput;
  /** Old output still being drawn: xterm answers its queries, and the program must not get those. */
  replays: RefObject<number>;
  setFailed: (value: boolean) => void;
  /** Input the run it was meant for can no longer take. */
  setLost: (text: string) => void;
}

/** Sends what is typed to the program, in order. A piece stays in `typed` until the program has it. */
export function connectInput({ term, api, typed, replays, setFailed, setLost }: Connection): () => void {
  let closed = false;
  let size: [number, number] | undefined = [term.cols, term.rows];
  let run: string | undefined;
  let writing = false;
  const flush = async () => {
    if (!run || writing || closed) return;
    writing = true;
    try {
      while (!closed && (size || typed.data)) {
        const data = firstPiece(typed.data);
        const input = { run, data, size };
        size = undefined;
        await api.write(input);
        typed.data = typed.data.slice(data.length);
      }
    } catch {
      if (!closed) setFailed(true);
      closed = true;
    } finally {
      writing = false;
    }
  };
  const attached = (id: string) => {
    if (closed) return;
    if (typed.run && typed.run !== id) {
      setLost(leftoverText(typed));
      typed.data = '';
    }
    setFailed(false);
    run = typed.run = id;
    void flush();
  };
  void api.attach().then(attached, () => {
    if (!closed) setFailed(true);
  });
  const input = term.onData((data) => {
    if (closed || replays.current) return;
    typed.data += data;
    void flush();
  });
  const resize = term.onResize(({ cols, rows }) => {
    size = [cols, rows];
    void flush();
  });
  return () => {
    closed = true;
    input.dispose();
    resize.dispose();
  };
}
