/** The app's one voice engine and what the screens need beside its own state. */
import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { addCaption, captionPiece, type CaptionPiece } from '@qlan-ro/mainframe-client-core/voice/captions';
import { createChatVoiceTarget } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import type { Speech, VoiceClock, VoiceMedia } from '@qlan-ro/mainframe-client-core/voice/ports';
import { VoiceEngine, type VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { chatVoiceSource } from './chat-source';
import { connectLive } from './platform/live-connection';
import { startRecording } from './platform/recorder';
import { SystemSpeech } from './platform/system-speech';
import { readVoicePrefs, writeVoicePrefs } from './voice-prefs';
import { voiceApi } from './voice-client';

/** The conversation voice was started in. */
export interface VoiceSubject {
  readonly controller: AcpChatController;
  readonly name: string;
  readonly create: () => Promise<unknown>;
}

interface VoiceUi {
  readonly subject: VoiceSubject | null;
  readonly caption: CaptionPiece | null;
  /** Unsent words by chat id, until that chat's composer is on screen to take them. */
  readonly drafts: Readonly<Record<string, string>>;
  /** The first-use dialog, and what opened it. */
  readonly setup: { readonly subject: VoiceSubject; readonly reason: 'first-use' | 'key' } | null;
  /** How many panels are on screen. The bar stands in while there is none. */
  readonly panels: number;
  /** Where the focus goes once that control is on screen: set by what the person pressed, taken once. */
  readonly focus: 'panel' | 'button' | null;
}

export const useVoiceUi = create<VoiceUi>(() => ({
  subject: null,
  caption: null,
  drafts: {},
  setup: null,
  panels: 0,
  focus: null,
}));

const caption = (piece: CaptionPiece) => useVoiceUi.setState((s) => ({ caption: addCaption(s.caption, piece) }));

const media: VoiceMedia = {
  connect: (events) =>
    connectLive({
      ...events,
      message(data) {
        const piece = captionPiece(data);
        if (piece) caption(piece);
        events.message(data);
      },
    }),
  record: startRecording,
};

const systemSpeech = new SystemSpeech();

const speech: Speech = {
  read(text) {
    useVoiceUi.setState({ caption: { who: 'voice', text } });
    return systemSpeech.read(text);
  },
  stop: () => systemSpeech.stop(),
};

const clock: VoiceClock = {
  now: () => Date.now(),
  schedule(run, delayMs) {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  },
};

function keepDraft(targetId: string, text: string): void {
  useVoiceUi.setState(({ drafts }) => ({
    drafts: { ...drafts, [targetId]: [drafts[targetId], text].filter(Boolean).join('\n\n') },
  }));
}

export const voiceEngine = new VoiceEngine({
  api: voiceApi,
  media,
  speech,
  clock,
  createId: () => crypto.randomUUID(),
  keepDraft,
});

export function useVoiceSnapshot(): VoiceSnapshot {
  return useSyncExternalStore(voiceEngine.subscribe, voiceEngine.getSnapshot);
}

/** Whether voice is on in the chat `controller` belongs to. */
export function useVoiceIsHere(controller: AcpChatController | undefined): boolean {
  const { phase } = useVoiceSnapshot();
  const subject = useVoiceUi((s) => s.subject);
  return phase !== 'off' && controller !== undefined && subject?.controller === controller;
}

export async function startVoice(subject: VoiceSubject, mode: VoiceMode): Promise<void> {
  writeVoicePrefs({ mode });
  useVoiceUi.setState({ subject, caption: null, focus: 'panel', setup: null });
  await voiceEngine.start(mode, createChatVoiceTarget(chatVoiceSource(subject.controller, subject.create)));
}

/** The voice button: nothing is recorded or connected before the person agreed once and a key is set. */
export async function askForVoice(subject: VoiceSubject): Promise<void> {
  const { agreed, mode } = readVoicePrefs();
  if (!agreed) return useVoiceUi.setState({ setup: { subject, reason: 'first-use' } });
  // When the daemon cannot answer, starting shows why.
  const status = await voiceApi.status().catch(() => null);
  if (status && !status.hasKey) return useVoiceUi.setState({ setup: { subject, reason: 'key' } });
  await startVoice(subject, mode);
}

export async function endVoice(): Promise<void> {
  useVoiceUi.setState({ focus: 'button' });
  await voiceEngine.end();
}
