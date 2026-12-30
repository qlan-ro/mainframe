import type { NotificationAnswer } from '@qlan-ro/mainframe-client-core/api/device-requests';
import { create } from 'zustand';

export interface PushedRequest {
  chatId: string;
  /** The one the notice was about, when it says. */
  requestId?: string;
  /** The session's name, when the notice may say it. */
  session?: string;
  kind: 'permission' | 'question' | 'plan';
  title: string;
  command?: string;
  text: string[];
  options?: string[];
  /** What this phone may answer before the session is here. */
  allow?: NotificationAnswer;
  reject?: NotificationAnswer;
  state: 'asks' | 'sending' | 'allowed' | 'rejected' | 'answered' | 'failed';
}

/** What a tapped notice asks, until the session itself shows it. */
export const usePushedRequest = create<{ request: PushedRequest | null }>(() => ({ request: null }));

export const forgetPushedRequest = (chatId: string) =>
  usePushedRequest.setState(({ request }) => (request?.chatId === chatId ? { request: null } : { request }));

export const stillAsks = ({ state }: PushedRequest) => state === 'asks' || state === 'sending' || state === 'failed';
