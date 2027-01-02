import type { VoiceEnd } from '@qlan-ro/mainframe-client-core/voice/conversation';
import type { VoicePhase, VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import type { VoiceHold } from './voice-guards';

export type VoiceTone = 'live' | 'warning' | 'fail' | 'muted';
/** What the person can do about a problem, apart from trying again. */
export type VoiceFix = 'billing' | 'microphone';

export interface VoiceView {
  readonly label: string;
  /** The label where there is no room for `detail`. */
  readonly brief: string;
  readonly tone: VoiceTone;
  /** What went wrong or what to do now. It takes the caption's place. */
  readonly detail: string | null;
  readonly fix: VoiceFix | null;
  readonly retry: 'resume' | 'recording' | null;
}

/** What only the phone knows about the session. */
export interface PhoneFacts {
  readonly held: VoiceHold | null;
  readonly workerOnline: boolean;
  readonly workerName: string;
}

interface Problem {
  readonly text: string;
  readonly fix?: VoiceFix;
}

const REFUSED = { text: 'OpenAI refused the voice request.' };
const NO_KEY = 'Voice needs your OpenAI key. Add it in Mainframe on your computer.';
const TOO_LONG = { text: 'That recording is too long. Keep it under 10 minutes.' };

const PROBLEMS: Record<NonNullable<VoiceSnapshot['notice']>, Problem> = {
  voice_access_denied: { text: 'Voice needs one of your own workers. This one belongs to a project.' },
  voice_no_key: { text: NO_KEY },
  voice_key_store: { text: 'Your worker could not read your OpenAI key.' },
  voice_key_locked: { text: 'The keychain on your computer is locked. Unlock it there and try again.' },
  voice_key_wrong_host: { text: 'Your OpenAI key is not allowed for OpenAI’s address.' },
  voice_key_rejected: { text: 'OpenAI did not accept your key. Change it in Mainframe on your computer.' },
  voice_quota_exceeded: { text: 'Your OpenAI account has no credit left. Add credit first.', fix: 'billing' },
  voice_rate_limited: { text: 'OpenAI is limiting your requests. Wait a minute first.' },
  voice_model_unavailable: { text: 'Your OpenAI account cannot use the voice model.' },
  voice_provider_unavailable: { text: 'Your worker could not reach OpenAI.' },
  voice_provider_timeout: { text: 'OpenAI did not answer in time.' },
  voice_provider_refused: REFUSED,
  voice_invalid_request: REFUSED,
  voice_session_not_found: REFUSED,
  voice_unsupported_audio: { text: 'OpenAI could not read the recording.' },
  voice_recording_too_large: TOO_LONG,
  voice_recording_too_long: TOO_LONG,
  unreachable: { text: 'Voice could not connect. Check that this phone and your worker are online.' },
  'send-refused': { text: 'Your words were not sent. They are in the message box.' },
  'nothing-heard': { text: 'No words came through. Say it again.' },
  'microphone-failed': { text: 'The microphone stopped. Nothing was sent.' },
  'speech-failed': { text: 'This phone could not read the reply aloud. It is in the chat.' },
  'voice-error': { text: 'OpenAI reported a problem with the voice.' },
  'content-blocked': { text: 'OpenAI’s safety filter stopped the voice conversation. The agent keeps working.' },
};

type Look = Pick<VoiceView, 'label' | 'tone'> & { readonly detail?: string };

const LIVE: Record<VoicePhase, Look> = {
  off: { label: 'Voice is off', tone: 'muted' },
  connecting: { label: 'Connecting', tone: 'muted' },
  listening: { label: 'Listening', tone: 'live' },
  working: { label: 'Thinking', tone: 'live' },
  speaking: { label: 'Speaking', tone: 'live' },
  muted: { label: 'Muted', tone: 'muted' },
  ready: { label: 'Ready', tone: 'muted' },
  'needs-you': {
    label: 'Waiting for your approval',
    tone: 'warning',
    detail: 'Answer on screen. Voice cannot approve for you.',
  },
  'lost-connection': { label: 'Connection lost', tone: 'fail', detail: 'The agent keeps working.' },
  paused: { label: 'Paused after 30 minutes', tone: 'muted', detail: 'Continue to start a new voice session.' },
  'no-key': { label: 'No OpenAI key', tone: 'fail', detail: NO_KEY },
  'no-permission': { label: 'No microphone', tone: 'fail', detail: 'Allow the microphone for Mainframe in Settings.' },
};

const EXACT: Partial<Record<VoicePhase, Look>> = {
  listening: { label: 'Recording', tone: 'live', detail: 'Tap Send when you are done.' },
  speaking: { label: 'Reading the answer', tone: 'live' },
  ready: { label: 'Ready', tone: 'muted', detail: 'Tap Talk and say what you need.' },
};

const HELD: Record<'live' | 'exact', Record<VoiceHold, string>> = {
  live: {
    call: 'A call or another app needed the microphone. Unmute to go on.',
    headset: 'Your headset disconnected. Unmute to go on with this phone.',
    background: 'You left Mainframe. Unmute to go on.',
  },
  exact: {
    call: 'A call or another app needed the microphone. Anything you had said is in the message box.',
    headset: 'Your headset disconnected. Anything you had said is in the message box.',
    background: 'You left Mainframe. Anything you had said is in the message box.',
  },
};

const ANSWERED: Record<VoiceHold, string> = {
  call: 'The agent answered during your call.',
  headset: 'The agent answered after your headset disconnected.',
  background: 'The agent answered while you were away.',
};

const RESUMABLE = new Set<VoicePhase>(['lost-connection', 'paused', 'no-permission', 'no-key']);

function lookOf({ mode, phase, agentRunning }: VoiceSnapshot): Look {
  if (mode === 'exact' && phase === 'working' && !agentRunning)
    return { label: 'Writing down your words', tone: 'live' };
  return (mode === 'exact' && EXACT[phase]) || LIVE[phase];
}

function heldDetail({ mode, phase, answer }: VoiceSnapshot, held: VoiceHold | null): string | undefined {
  if (!held || !mode || (phase !== 'muted' && phase !== 'ready')) return undefined;
  if (answer !== 'unheard') return HELD[mode][held];
  return mode === 'live' ? `${ANSWERED[held]} The microphone stays off until you unmute.` : ANSWERED[held];
}

/** Everything the panel and the bar say about the session. */
export function voiceView(snapshot: VoiceSnapshot, phone: PhoneFacts): VoiceView {
  const { phase, notice, canRetryRecording } = snapshot;
  const look = lookOf(snapshot);
  const problem = notice ? PROBLEMS[notice] : undefined;
  const lost = phase === 'lost-connection';
  // The offer to hear the answer says more than how to talk.
  const hint = phase === 'ready' && snapshot.answer ? undefined : look.detail;
  // What is said now would only become a draft, so this outranks everything but a session that is not on.
  const offline = !phone.workerOnline && !RESUMABLE.has(phase) && phase !== 'connecting';
  const label = lost && notice ? 'Voice stopped' : look.label;
  return {
    label,
    brief: offline ? 'Worker offline' : label,
    tone: offline || (problem && look.tone === 'muted') ? 'fail' : look.tone,
    detail: offline
      ? `${phone.workerName} is offline.${phase === 'needs-you' ? '' : ' What you say waits in the message box.'}`
      : (problem?.text ?? heldDetail(snapshot, phone.held) ?? hint ?? null),
    fix: problem?.fix ?? (phase === 'no-permission' ? 'microphone' : null),
    retry: canRetryRecording ? 'recording' : RESUMABLE.has(phase) ? 'resume' : null,
  };
}

export const ENDINGS: Record<Exclude<VoiceEnd, 'replaced'> | 'background', string> = {
  quiet: 'Voice ended: nobody spoke for a while. The agent keeps working.',
  'access-lost': 'Voice ended: you no longer have access to this chat.',
  'chat-ended': 'Voice ended: the session was archived or deleted.',
  'microphone-lost': 'Voice ended: the microphone was disconnected. What you said until then is in the message box.',
  'audience-changed': 'Voice ended: the people who can read this chat changed. Your words are in the message box.',
  'not-allowed': 'Voice is off: the project’s owner has not allowed it with shared bots.',
  background: 'Voice ended while Mainframe was in the background. The agent keeps working.',
};
