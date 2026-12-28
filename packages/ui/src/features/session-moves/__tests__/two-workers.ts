/**
 * The chat's worker and the one it moves to, behind `fetch`. They keep the daemon's own rules of ownership and
 * throw as soon as the chat is active on both or its last copy goes. Nothing else about a move is faked.
 */
import { conversation, FINGERPRINT, Refusal, reviewOf, WORKER_ID } from './hand-off-fixtures';

export const MAC = 'http://mac';
export const STUDIO = 'http://studio';
export const LINK_ID = `worker:${WORKER_ID}`;

type Link = { moveId: string; workerId: string; projectId: string; fingerprint: string };
type Fault = 'unreached' | 'lost' | Refusal;
interface Held {
  reached: Promise<void>;
  release: () => void;
}

const offline = () => new TypeError('Failed to fetch');
const answer = (data: unknown) => Response.json({ success: true, data });
const stepOf = (path: string) => path.split('/').pop()!;

export function twoWorkers() {
  const mac = { updatedAt: 't1', link: null as Link | null, ruledOut: new Set<string>(), listed: 'c1', deleted: false };
  const studio = { copies: new Map<string, 'files' | 'staged'>(), chats: new Map<string, string>() };
  const down = new Set<string>();
  const faults = new Map<string, Fault[]>();
  const holds = new Map<string, { arrive: () => void; go: Promise<void> }>();
  const log: string[] = [];
  let life = 0;

  const refuse = (error: string) => new Refusal(409, error);

  function onMac(step: string, body: Record<string, unknown>): unknown {
    if (mac.deleted) return new Refusal(404, 'Chat not found');
    switch (step) {
      case 'move':
        return mac.link;
      case 'conversation':
        return { ...conversation, updatedAt: mac.updatedAt };
      case 'review':
        return { ...reviewOf(), updatedAt: mac.updatedAt };
      case 'export-stream':
        return new Response('files');
      case 'resolve':
        if (!mac.link) mac.ruledOut.add(body.moveId as string);
        return mac.link;
      case 'commit': {
        const link = body.link as Link;
        const { updatedAt } = body.check as { updatedAt: string };
        if (Object.keys(link).sort().join() !== 'fingerprint,moveId,projectId,workerId') return refuse('unknown field');
        if (mac.ruledOut.has(link.moveId)) return refuse('The move was cancelled');
        if (updatedAt !== mac.updatedAt) return refuse('The source changed since review');
        if (studio.copies.get(link.moveId) !== 'staged') throw new Error('Committed a chat that was not copied');
        return (mac.link ??= link);
      }
      case 'arrived':
        mac.listed = body.chatId as string;
        return { ok: true };
    }
    throw new Error(`Unexpected request to the Mac: ${step}`);
  }

  function onStudio(step: string, body: Record<string, unknown>, path: string): unknown {
    const moveId = step === 'bundle' ? path.split('/').slice(-2)[0]! : (body.moveId as string);
    switch (step) {
      case 'continuation-worker-id':
        return { id: WORKER_ID };
      case 'continuations':
        return { objectFormat: 'sha1', tips: [] };
      case 'bundle':
        studio.copies.set(moveId, 'files');
        return { moveId, fingerprint: FINGERPRINT, bytes: 5 };
      case 'stage':
        if (studio.copies.get(moveId) !== 'files') return refuse('No files');
        studio.copies.set(moveId, 'staged');
        return { moveId, fingerprint: FINGERPRINT };
      case 'activate':
        if (mac.link?.moveId !== moveId) throw new Error('The chat is active on both workers');
        studio.chats.set(moveId, 'dest-chat');
        return { id: 'dest-chat', title: conversation.title };
      case 'review':
        return { git: reviewOf({ manifest: { fingerprint: 'edited' } as never }).git, path: '~/north' };
      case 'discard':
        if (!mac.deleted && !mac.ruledOut.has(moveId)) throw new Error('Removed a copy the chat may still move to');
        return studio.copies.delete(moveId);
    }
    throw new Error(`Unexpected request to Studio: ${step}`);
  }

  async function fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const { origin, pathname: path } = new URL(url);
    if (origin !== MAC && origin !== STUDIO) throw new Error(`Asked a worker that has no part in the move: ${url}`);
    const mine = life;
    const quit = () => (mine === life ? undefined : new Promise<never>(() => undefined));
    const step = stepOf(path);
    const hold = holds.get(step);
    if (hold) {
      holds.delete(step);
      hold.arrive();
      await hold.go;
    }
    const fault = faults.get(step)?.shift();
    if (down.has(origin) || fault === 'unreached' || init.signal?.aborted)
      return (await quit()) ?? Promise.reject(offline());
    log.push(`${origin === MAC ? 'mac' : 'studio'} ${step}`);
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const data = fault instanceof Refusal ? fault : origin === MAC ? onMac(step, body) : onStudio(step, body, path);
    await quit();
    if (fault === 'lost') throw offline();
    if (data instanceof Response) return data;
    if (data instanceof Refusal) return Response.json({ success: false, error: data.error }, { status: data.status });
    return answer(data);
  }

  return {
    mac,
    studio,
    down,
    log,
    fetch,
    fail: (step: string, ...next: Fault[]) => void faults.set(step, next),
    /** Stops the next request of this kind before the worker sees it. */
    hold(step: string): Held {
      let arrive = () => {};
      let release = () => {};
      const reached = new Promise<void>((resolve) => (arrive = resolve));
      const go = new Promise<void>((resolve) => (release = resolve));
      holds.set(step, { arrive, go });
      return { reached, release };
    },
    /** The app is gone: it hears no answer any more. */
    quit: () => void life++,
    /** Where the chat can go on, and whether anything is left of a move that came to nothing. */
    standing: () => ({
      active: [...(mac.link ? [] : ['mac']), ...(studio.chats.size ? ['studio'] : [])],
      spare: [...studio.copies.keys()].filter((id) => !studio.chats.has(id)).length,
    }),
  };
}
export type TwoWorkers = ReturnType<typeof twoWorkers>;
