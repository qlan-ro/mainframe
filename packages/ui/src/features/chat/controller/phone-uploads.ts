import { create } from 'zustand';
import type { z } from 'zod';
import type { embedUploadsCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';

type Report = Omit<z.output<typeof embedUploadsCommand>, 'version' | 'type'>;
export type PhoneUpload = Partial<Report> &
  Pick<Report, 'key' | 'chatId'> & {
    /** The phone sends no pictures for it: it only keeps its place behind one that waits for some. */
    placeOnly?: boolean;
  };

const TICK_MS = 250;
/** Without a word from the phone for this long, the page sends the pictures from the copies it was given. */
const SILENT_TICKS = 120;

/** Messages that wait for pictures the phone sends itself, and those sent behind them, in the order they were sent. */
export const usePhoneUploads = create<{ uploads: readonly PhoneUpload[] }>(() => ({ uploads: [] }));

const uploads = () => usePhoneUploads.getState().uploads;
const find = (key: string) => uploads().find((upload) => upload.key === key);

export function expectPhoneUpload(upload: PhoneUpload): void {
  if (!find(upload.key)) usePhoneUploads.setState({ uploads: [...uploads(), upload] });
}

/** What the phone says of one. It repeats itself, so a word on a message that isn't here yet is not lost. */
export function reportPhoneUpload(report: Report): void {
  usePhoneUploads.setState({ uploads: uploads().map((upload) => (upload.key === report.key ? report : upload)) });
}

export function endPhoneUpload(key: string): void {
  if (find(key)) usePhoneUploads.setState({ uploads: uploads().filter((upload) => upload.key !== key) });
}

export const chatAwaitsPhoneUpload = (chatId: string) => uploads().some((upload) => upload.chatId === chatId);

const tick = () => new Promise((resolve) => setTimeout(resolve, TICK_MS));

/** Waits for the messages sent before it in its chat, so they reach the agent in order, then for its own pictures. */
export async function phoneUploadIds(chatId: string, key: string, live: () => boolean): Promise<string[] | undefined> {
  const own = uploads().findIndex((upload) => upload.key === key);
  const ahead = uploads().slice(0, own < 0 ? undefined : own);
  for (const { key: earlier } of ahead.filter((upload) => upload.chatId === chatId)) {
    while (live() && find(earlier)) await tick();
  }
  let last = find(key);
  if (last?.placeOnly) return undefined;
  for (let silent = 0; last && live() && silent < SILENT_TICKS; silent += 1) {
    if (last.attachmentIds) return last.attachmentIds;
    if (last.failed) throw new Error(`Picture ${last.at} did not go through.`);
    await tick();
    const now = find(key);
    if (now !== last) silent = 0;
    last = now;
  }
  return undefined;
}
