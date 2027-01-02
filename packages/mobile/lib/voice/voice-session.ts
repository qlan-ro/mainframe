/** The app's one voice engine, and what the screens need beside its own state. */
import { useSyncExternalStore } from 'react';
import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { addCaption, captionPiece, type CaptionPiece } from '@qlan-ro/mainframe-client-core/voice/captions';
import type { VoiceEnd } from '@qlan-ro/mainframe-client-core/voice/conversation';
import type { Speech, VoiceMedia, VoiceTarget } from '@qlan-ro/mainframe-client-core/voice/ports';
import { VoiceEngine, type VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import type { VoiceRoute } from '../../modules/voice-audio';
import { showToast } from '../../store/toast';
import { refuseReadingWhile, stopReading } from './read-aloud';
import { createPhoneVoiceApi } from './voice-api';
import { guardVoice, type PhoneSignals, type VoiceHold } from './voice-guards';
import { audioRoute, clock, media as phoneMedia, phoneSignals, speech as phoneSpeech } from './voice-platform';
import { preferredMode, rememberMode, useVoicePrefs } from './voice-prefs';
import { ENDINGS } from './voice-view';

/** The conversation voice is started in. */
export interface VoiceSubject {
  readonly id: string;
  readonly name: string;
  /** Who answers there, when `name` is a session's title. */
  readonly speaker?: string;
  /** The paired worker the chat runs on. None for a shared bot. */
  readonly workerId: string | null;
  readonly workerName: string;
  readonly shared: boolean;
  target(): Promise<VoiceTarget>;
  /** Adds unsent words to this chat's message box. */
  keepDraft(text: string): void;
  /** Shows the chat again. */
  open(): void;
}

interface VoiceUi {
  readonly subject: VoiceSubject | null;
  readonly caption: CaptionPiece | null;
  readonly held: VoiceHold | null;
  readonly workerOnline: boolean;
  readonly route: VoiceRoute | null;
  /** The conversation the first-use sheet asks about. */
  readonly setup: VoiceSubject | null;
  /** How many message boxes on screen show voice. The floating bar stands in while there is none. */
  readonly panels: number;
}

const IDLE = { caption: null, held: null, workerOnline: true, route: null };

export const useVoiceUi = create<VoiceUi>(() => ({ ...IDLE, subject: null, setup: null, panels: 0 }));

/** Whether the worker of the conversation can be reached right now. */
export const reportOnline = (workerOnline: boolean) => useVoiceUi.setState({ workerOnline });

const caption = (piece: CaptionPiece) => useVoiceUi.setState((s) => ({ caption: addCaption(s.caption, piece) }));

const media: VoiceMedia = {
  connect: (events) =>
    phoneMedia.connect({
      ...events,
      message(data) {
        const piece = captionPiece(data);
        if (piece) caption(piece);
        events.message(data);
      },
    }),
  record: phoneMedia.record,
};

const speech: Speech = {
  read(text) {
    useVoiceUi.setState({ caption: { who: 'voice', text } });
    return phoneSpeech.read(text);
  },
  stop: phoneSpeech.stop,
};

/** Outlives a session: words can come back after the next one began. */
const composers = new Map<string, VoiceSubject['keepDraft']>();

export const voiceEngine = new VoiceEngine({
  api: createPhoneVoiceApi(() => useVoiceUi.getState().subject?.workerId ?? null),
  media,
  speech,
  clock,
  createId: () => randomUUID(),
  keepDraft: (targetId, text) => composers.get(targetId)?.(text),
});

let endGuards = () => {};

function beginGuards(signals: PhoneSignals): void {
  endGuards();
  endGuards = guardVoice(voiceEngine, {
    signals,
    clock,
    held: (held) => useVoiceUi.setState({ held }),
    leftBehind: () => showToast(ENDINGS.background),
  });
}

let explained: VoiceSnapshot['ended'] = null;
voiceEngine.subscribe(() => {
  const { phase, ended } = voiceEngine.getSnapshot();
  if (phase === 'off') endGuards();
  if (ended === explained) return;
  explained = ended;
  if (ended && ended !== 'replaced') showToast(ENDINGS[ended]);
});

export function useVoiceSnapshot(): VoiceSnapshot {
  return useSyncExternalStore(voiceEngine.subscribe, voiceEngine.getSnapshot);
}

export function useVoiceIsHere(id: string): boolean {
  const { phase } = useVoiceSnapshot();
  const subject = useVoiceUi((s) => s.subject);
  return phase !== 'off' && subject?.id === id;
}

/** Sends typed text through the session in this conversation, so its answer is read. False when it cannot take it. */
export function sendAloud(id: string, text: string): boolean {
  return voiceEngine.getSnapshot().targetId === id && voiceEngine.sendDraft(text);
}

/** This conversation is about to send `text` itself, with photos or as a steer: its answer is read while voice is on here. */
export function expectAnswer(id: string, text: string): void {
  if (voiceEngine.getSnapshot().targetId === id) voiceEngine.expectReply(text);
}

/** The start under way until the engine takes over. Nothing on screen shows it yet, so it may be tapped again. */
let starting: { readonly id: string; readonly mode: VoiceMode } | null = null;
let starts = 0;

refuseReadingWhile(() => starting !== null || voiceEngine.getSnapshot().phase !== 'off');

/** Null when another start replaced this one. */
async function prepare(subject: VoiceSubject, replaced: () => boolean) {
  await voiceEngine.end('replaced');
  if (replaced()) return null;
  useVoiceUi.setState({ ...IDLE, subject, setup: null });
  const target = await subject.target();
  if (replaced()) return null;
  const signals = await phoneSignals((route) => useVoiceUi.setState({ route }));
  return replaced() ? null : { target, signals };
}

export async function startVoice(subject: VoiceSubject, mode: VoiceMode): Promise<void> {
  if (starting?.id === subject.id && starting.mode === mode) return;
  const start = ++starts;
  const replaced = () => start !== starts;
  starting = { id: subject.id, mode };
  stopReading();
  rememberMode(subject.shared, mode);
  composers.set(subject.id, subject.keepDraft);
  try {
    const prepared = await prepare(subject, replaced);
    if (!prepared) return;
    starting = null;
    beginGuards(prepared.signals);
    await voiceEngine.start(mode, prepared.target);
  } catch (error) {
    if (replaced()) return;
    starting = null;
    console.warn('[voice] did not start', error);
    showToast('Voice could not start. Try again.');
  }
}

/** The voice button: nothing is recorded or connected before the person agreed once. */
export async function askForVoice(subject: VoiceSubject): Promise<void> {
  if (!useVoicePrefs.getState().agreed) return useVoiceUi.setState({ setup: subject });
  await startVoice(subject, preferredMode(subject.shared));
}

export function isVoiceIn(id: string): boolean {
  return voiceEngine.getSnapshot().phase !== 'off' && useVoiceUi.getState().subject?.id === id;
}

/** The new session voice was started in has its chat: the screens and unsent words follow voice there. */
export function moveVoice(from: string, subject: VoiceSubject): void {
  composers.set(subject.id, subject.keepDraft);
  useVoiceUi.setState((s) => (s.subject?.id === from ? { subject } : {}));
}

/** The conversation is gone: ends its voice, a start under way and the first-use sheet included. `reason` as in `end`. */
export function leaveVoice(id: string, reason: VoiceEnd | null = null): void {
  useVoiceUi.setState((s) => (s.setup?.id === id ? { setup: null } : {}));
  if (starting?.id === id) {
    starts++;
    starting = null;
  }
  if (isVoiceIn(id)) void voiceEngine.end(reason);
}

export async function setVoiceMuted(muted: boolean): Promise<void> {
  if (!muted && useVoiceUi.getState().held) await audioRoute.resume();
  useVoiceUi.setState({ held: null });
  voiceEngine.setMuted(muted);
}

/** Says the latest answer from its start. After a call the phone's sound is taken back first; a muted microphone stays muted. */
export async function hearAnswer(): Promise<void> {
  if (useVoiceUi.getState().held) await audioRoute.resume();
  useVoiceUi.setState({ held: null });
  voiceEngine.repeatAnswer();
}

export async function talk(): Promise<void> {
  useVoiceUi.setState({ held: null });
  await voiceEngine.record();
}
