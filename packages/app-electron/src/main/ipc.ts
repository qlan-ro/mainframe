import type { IpcMainInvokeEvent, WebContents } from 'electron';
import { z } from 'zod';
import { isAppAddress } from './address';
import { log } from './log';

/** The top frame of the app's window, while it shows the app. Its frames and every other page are refused. */
function fromApp({ senderFrame, sender }: IpcMainInvokeEvent, contents: WebContents): boolean {
  return sender === contents && !!senderFrame && senderFrame === contents.mainFrame && isAppAddress(senderFrame.url);
}

type Handle = <T extends z.ZodTuple>(channel: string, args: T, run: (...args: z.infer<T>) => unknown) => void;

/** Calls are registered on the app's own window, so no other window has a channel to call. */
export function callsFrom(contents: WebContents): Handle {
  return (channel, schema, run) =>
    contents.ipc.handle(channel, (event, ...args: unknown[]) => {
      if (!fromApp(event, contents)) {
        log('warn', 'ipc', 'refused a page that is not the app', { channel });
        throw new Error(`${channel} is not for this page`);
      }
      const given = schema.safeParse(args);
      if (!given.success) {
        log('warn', 'ipc', 'refused the arguments of a call', { channel });
        throw new Error(`Wrong arguments for ${channel}`);
      }
      return run(...given.data);
    });
}
