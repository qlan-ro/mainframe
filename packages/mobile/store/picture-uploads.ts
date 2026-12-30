import { create } from 'zustand';
import { removeAttachment } from '../lib/api';
import { uploadPicture, type Picture } from '../lib/upload-picture';
import { useComposerDrafts } from './composer-drafts';
import { useServersStore } from './servers';

type DraftPicture = Picture & { uri: string };
export interface PictureUpload {
  state: 'waiting' | 'sending' | 'ready' | 'failed';
  part: number;
  id?: string;
}
interface Job {
  draftKey: string;
  chatId: string;
  serverId: string | null;
  picture: DraftPicture;
  tries: number;
  stop: AbortController;
}

const TRIES = 3;
const PAUSE_MS = 2_000;

/** How far each picture of a message is, by its draft and address. One is sent at a time, in the order they were added. */
export const usePictureUploads = create<Record<string, PictureUpload | undefined>>(() => ({}));

const jobs = new Map<string, Job>();
/** Pictures of messages that left the box with some still under way. */
const taken = new Set<string>();
let busy = false;

const idOf = (draftKey: string, uri: string) => `${draftKey}\n${uri}`;
export const pictureUpload = (draftKey: string, uri: string) => usePictureUploads.getState()[idOf(draftKey, uri)];
export const useDraftPictureUpload = (draftKey: string, uri: string) =>
  usePictureUploads((uploads) => uploads[idOf(draftKey, uri)]);
const set = (id: string, upload: PictureUpload | undefined) => usePictureUploads.setState({ [id]: upload });

async function run(id: string, job: Job) {
  job.tries += 1;
  set(id, { state: 'sending', part: 0 });
  try {
    if (useServersStore.getState().activeId !== job.serverId) throw new Error('Another computer is open');
    const onPart = (part: number) => jobs.get(id) === job && set(id, { state: 'sending', part });
    const stored = await uploadPicture(job.chatId, job.picture, onPart, job.stop.signal);
    if (jobs.get(id) === job) set(id, { state: 'ready', part: 1, id: stored });
  } catch (error) {
    if (jobs.get(id) !== job) return;
    console.warn('[pictures] upload failed', error);
    if (job.tries >= TRIES) return set(id, { state: 'failed', part: 0 });
    set(id, { state: 'waiting', part: 0 });
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS * job.tries));
  }
}

async function work() {
  if (busy) return;
  busy = true;
  for (;;) {
    const next = [...jobs].find(([id]) => usePictureUploads.getState()[id]?.state === 'waiting');
    if (!next) break;
    await run(...next);
  }
  busy = false;
}

/** The person takes a picture out of the message: the worker forgets it when it was there already. */
export function forgetPicture(draftKey: string, uri: string) {
  const id = idOf(draftKey, uri);
  const job = jobs.get(id);
  const stored = usePictureUploads.getState()[id]?.id;
  if (!job || !stored || taken.has(id)) return;
  removeAttachment(job.chatId, stored, () => {
    if (useServersStore.getState().activeId !== job.serverId) throw new Error('Another computer is open');
  }).catch((error) => console.warn('[pictures] a removed picture stays with its chat', error));
}

/** The pictures of a chat's draft as it now is: new ones go out, removed ones stop. */
export function followDraftPictures(draftKey: string, chatId: string, pictures: readonly DraftPicture[]) {
  const held = new Set(pictures.map(({ uri }) => idOf(draftKey, uri)));
  for (const [id, job] of jobs) {
    if (job.draftKey !== draftKey || held.has(id) || taken.has(id)) continue;
    jobs.delete(id);
    set(id, undefined);
    job.stop.abort();
  }
  const { activeId: serverId } = useServersStore.getState();
  for (const picture of pictures) {
    const id = idOf(draftKey, picture.uri);
    if (jobs.has(id)) continue;
    jobs.set(id, { draftKey, chatId, serverId, picture, tries: 0, stop: new AbortController() });
    set(id, { state: 'waiting', part: 0 });
  }
  void work();
}

/** Keeps a sent message's pictures going once they have left its draft. One that gave up is tried again. */
export function takePictures(draftKey: string, uris: readonly string[]) {
  const ids = uris.map((uri) => idOf(draftKey, uri));
  for (const id of ids) {
    const job = jobs.get(id);
    if (!job) continue;
    taken.add(id);
    if (usePictureUploads.getState()[id]?.state !== 'failed') continue;
    job.tries = 0;
    set(id, { state: 'waiting', part: 0 });
  }
  void work();
  return () => {
    for (const id of ids) taken.delete(id);
    const chatId = ids.map((id) => jobs.get(id)?.chatId).find(Boolean);
    if (chatId) followDraftPictures(draftKey, chatId, useComposerDrafts.getState().drafts[draftKey]?.images ?? []);
  };
}
