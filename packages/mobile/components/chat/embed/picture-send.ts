import type { embedUploadsCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { useComposerDrafts } from '../../../store/composer-drafts';
import { pictureUpload, takePictures } from '../../../store/picture-uploads';

export type UploadsReport = Omit<ReturnType<typeof embedUploadsCommand.parse>, 'version' | 'type'>;
type Message = { chatId: string; draftKey: string; key: string; uris: readonly string[] };
export type PictureSend = { attachmentIds?: string[]; uploading?: boolean; done: () => void };

const TICK_MS = 400;
/** The page may not have the message yet, or have missed a word: it hears each again after this many ticks. */
const REPEAT_TICKS = 8;

const storedIds = ({ draftKey, uris }: Message) => {
  const ids = uris.flatMap((uri) => pictureUpload(draftKey, uri)?.id ?? []);
  return ids.length === uris.length ? ids : undefined;
};

function progress(message: Message): UploadsReport {
  const { chatId, key, draftKey, uris } = message;
  const states = uris.map((uri) => pictureUpload(draftKey, uri));
  const open = Math.max(
    0,
    states.findIndex((upload) => upload?.state !== 'ready'),
  );
  const failed = states.findIndex((upload) => !upload || upload.state === 'failed');
  return {
    ...{ chatId, key, at: (failed < 0 ? open : failed) + 1, total: uris.length, part: states[open]?.part ?? 0 },
    ...(failed >= 0 && { failed: true }),
    attachmentIds: storedIds(message),
  };
}

/** The page still holds the message, or is yet to take it. */
function isOut({ key, draftKey }: Message) {
  const { copies, sending } = useComposerDrafts.getState();
  return copies[key]?.state === 'sending' || sending[draftKey]?.sent?.key === key;
}

function follow(message: Message, tell: (report: UploadsReport) => void, over: () => void) {
  let last = '';
  let quiet = 0;
  const timer = setInterval(() => {
    if (!isOut(message)) {
      clearInterval(timer);
      return over();
    }
    const report = progress(message);
    const now = JSON.stringify(report);
    quiet += 1;
    if (now === last && quiet < REPEAT_TICKS) return;
    [last, quiet] = [now, 0];
    tell(report);
  }, TICK_MS);
}

/** What the page is told of a message's pictures as it is sent; those still under way are followed until it is out. */
export function sendPictures(message: Message, tell: (report: UploadsReport) => void): PictureSend {
  const { draftKey, uris } = message;
  if (!uris.length || uris.some((uri) => !pictureUpload(draftKey, uri))) return { done: () => {} };
  const release = takePictures(draftKey, uris);
  const attachmentIds = storedIds(message);
  if (attachmentIds) return { attachmentIds, done: release };
  follow(message, tell, release);
  return { uploading: true, done: () => {} };
}
