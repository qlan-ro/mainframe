/** The app's one voice engine and what the screens need beside its own state. */
import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { addCaption, captionPiece, type CaptionPiece } from '@qlan-ro/mainframe-client-core/voice/captions';
import type { Speech, VoiceClock, VoiceMedia, VoiceTarget } from '@qlan-ro/mainframe-client-core/voice/ports';
import { VoiceEngine, type VoicePhase, type VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { connectLive } from './platform/live-connection';
import { startRecording } from './platform/recorder';
import { keepOneVoice } from './one-voice';
import { deviceSpeech, stopReading } from './read-aloud';
import { voiceApi } from './voice-client';
import { useVoicePrefs } from './voice-prefs';

/** The conversation voice is started in. */
export interface VoiceSubject {
  /** Tells its chat on screen from every other. */
  readonly key: unknown;
  readonly name: string;
  /** A shared bot's chat, which others read. */
  readonly shared: boolean;
  readonly dictate?: boolean;
  /** The session it is, for a chat on this worker. A new one gets its id with the first message. */
  chatId?(): string;
  target(): VoiceTarget;
  /** Shows the chat again. */
  open(): void;
  /** Adds unsent words to its message box. A chat of one's own takes them from `drafts` once it is on screen. */
  keepDraft?(text: string): void;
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

const speech: Speech = {
  read(text) {
    stopReading();
    useVoiceUi.setState({ caption: { who: 'voice', text } });
    return deviceSpeech.read(text);
  },
  stop() {
    stopReading();
    deviceSpeech.stop();
  },
};

const clock: VoiceClock = {
  now: () => Date.now(),
  schedule(run, delayMs) {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  },
};

/** Outlives a session: words can come back after the next one began. */
const composers = new Map<string, NonNullable<VoiceSubject['keepDraft']>>();

/** A dictation is over once its words are in the message box. */
function endDictation(): void {
  if (useVoiceUi.getState().subject?.dictate && voiceEngine.getSnapshot().phase !== 'off') void voiceEngine.end();
}

function keepDraft(targetId: string, text: string): void {
  if (voiceEngine.getSnapshot().targetId === targetId) queueMicrotask(endDictation);
  const composer = composers.get(targetId);
  if (composer) return composer(text);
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

keepOneVoice(voiceEngine, endDictation);

export function useVoiceSnapshot(): VoiceSnapshot {
  return useSyncExternalStore(voiceEngine.subscribe, voiceEngine.getSnapshot);
}

/** Whether voice is on in the chat whose subject has this key. */
export function useVoiceIsHere(key: unknown): boolean {
  const { phase } = useVoiceSnapshot();
  const subject = useVoiceUi((s) => s.subject);
  return phase !== 'off' && key !== undefined && subject?.key === key;
}

const DICTATING = new Set<VoicePhase>(['connecting', 'ready', 'listening', 'working']);

/** Whether the voice that is on only writes words into the message box, and nothing is wrong with it. */
export function useDictating(): boolean {
  const { phase, notice } = useVoiceSnapshot();
  return useVoiceUi((s) => s.subject?.dictate === true) && !notice && DICTATING.has(phase);
}

export async function startVoice(subject: VoiceSubject, mode: VoiceMode): Promise<void> {
  stopReading();

  const target = subject.target();
  if (subject.keepDraft) composers.set(target.id, subject.keepDraft);
  useVoiceUi.setState({ subject, caption: null, focus: 'panel', setup: null });
  const draftOnly: VoiceTarget =
    mode === 'exact' && !subject.shared
      ? {
          ...target,
          async send(text) {
            keepDraft(target.id, text);
            return { kind: 'dropped' };
          },
        }
      : target;
  await voiceEngine.start(mode, draftOnly);
  if (
    subject.dictate &&
    useVoiceUi.getState().subject?.key === subject.key &&
    voiceEngine.getSnapshot().mode === 'exact'
  )
    await voiceEngine.record();
}

/** The voice button: nothing is recorded or connected before the person agreed once and a key is set. */
export async function askForVoice(subject: VoiceSubject): Promise<void> {
  if (!useVoicePrefs.getState().agreed) return useVoiceUi.setState({ setup: { subject, reason: 'first-use' } });
  // When the daemon cannot answer, starting shows why.
  const status = await voiceApi.status().catch(() => null);
  if (status && !status.hasKey) return useVoiceUi.setState({ setup: { subject, reason: 'key' } });
  await startVoice(subject, subject.dictate || subject.shared ? 'exact' : 'live');
}

export async function endVoice(): Promise<void> {
  useVoiceUi.setState({ focus: 'button' });
  await voiceEngine.end();
}
