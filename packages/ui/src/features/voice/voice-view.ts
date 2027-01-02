import type { VoiceEnd } from '@qlan-ro/mainframe-client-core/voice/conversation';
import type { VoicePhase, VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';

export type VoiceTone = 'live' | 'warning' | 'fail' | 'muted';
/** What the person can do about a problem, apart from trying again. */
export type VoiceFix = 'key' | 'billing' | 'microphone';

export interface VoiceView {
  readonly label: string;
  readonly tone: VoiceTone;
  /** What went wrong or what to do now. It takes the caption's place. */
  readonly detail: string | null;
  readonly fix: VoiceFix | null;
  readonly retry: 'resume' | 'recording' | null;
}

interface Problem {
  readonly text: string;
  readonly fix?: VoiceFix;
}

const REFUSED = { text: 'OpenAI refused the voice request.' };

const PROBLEMS: Record<NonNullable<VoiceSnapshot['notice']>, Problem> = {
  voice_access_denied: { text: 'Voice works only in the Mainframe app.' },
  voice_no_key: { text: 'Voice needs your OpenAI key.', fix: 'key' },
  voice_key_store: { text: 'Mainframe could not read your OpenAI key.' },
  voice_key_locked: { text: 'Your keychain is locked. Unlock it and try again.' },
  voice_key_wrong_host: { text: 'Your OpenAI key is not allowed for OpenAI’s address.' },
  voice_key_rejected: { text: 'OpenAI did not accept your key.', fix: 'key' },
  voice_quota_exceeded: { text: 'Your OpenAI account has no credit left. Add credit first.', fix: 'billing' },
  voice_rate_limited: { text: 'OpenAI is limiting your requests. Wait a minute first.' },
  voice_model_unavailable: { text: 'Your OpenAI account cannot use the voice model.' },
  voice_provider_unavailable: { text: 'OpenAI could not be reached. Check your internet connection.' },
  voice_provider_timeout: { text: 'OpenAI did not answer in time.' },
  voice_provider_refused: REFUSED,
  voice_invalid_request: REFUSED,
  voice_session_not_found: REFUSED,
  voice_unsupported_audio: { text: 'OpenAI could not read the recording.' },
  voice_recording_too_large: { text: 'That recording is too long. Keep it under 10 minutes.' },
  voice_recording_too_long: { text: 'That recording is too long. Keep it under 10 minutes.' },
  unreachable: { text: 'Voice could not connect. Check your internet connection.' },
  'send-refused': { text: 'Your words were not sent. They are in the message box.' },
  'nothing-heard': { text: 'No words came through. Say it again.' },
  'microphone-failed': { text: 'The microphone stopped. Nothing was sent.' },
  'voice-error': { text: 'OpenAI reported a problem. If the voice went quiet, end it and start again.' },
  'content-blocked': { text: 'OpenAI’s safety filter ended the voice session. The agent keeps working.' },
  'speech-failed': { text: 'This computer couldn’t read the reply aloud. It is in the chat.' },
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
  'no-key': { label: 'No OpenAI key', tone: 'fail', detail: PROBLEMS.voice_no_key.text },
  'no-permission': {
    label: 'No microphone',
    tone: 'fail',
    detail: 'Check that one is connected and that Mainframe may use it in System Settings.',
  },
};

const EXACT: Partial<Record<VoicePhase, Look>> = {
  listening: { label: 'Listening', tone: 'live', detail: 'Finish dictation to put your words in the message box.' },
  speaking: { label: 'Reading the answer', tone: 'live' },
  ready: { label: 'Ready', tone: 'muted', detail: 'Press Talk and say what you need.' },
};

const FIXES: Partial<Record<VoicePhase, VoiceFix>> = { 'no-key': 'key', 'no-permission': 'microphone' };
const RESUMABLE = new Set<VoicePhase>(['lost-connection', 'paused', 'no-permission']);

function lookOf({ mode, phase, agentRunning, microphoneOn }: VoiceSnapshot, noSound: boolean): Look {
  if (noSound) return { label: 'No sound', tone: 'warning' };
  if (mode === 'live' && microphoneOn) return LIVE.listening;
  if (mode === 'exact' && phase === 'working' && !agentRunning)
    return { label: 'Writing down your words', tone: 'live' };
  return (mode === 'exact' && EXACT[phase]) || LIVE[phase];
}

function lostLabel(notice: VoiceSnapshot['notice']): string {
  if (notice === 'content-blocked') return 'Ended by OpenAI';
  return notice === 'unreachable' || notice?.startsWith('voice_')
    ? 'Voice did not start'
    : LIVE['lost-connection'].label;
}

/** Everything the panel and the bar say about the session. */
export function voiceView(
  snapshot: VoiceSnapshot,
  { online, noSound }: { online: boolean; noSound: boolean },
): VoiceView {
  const { phase, notice, canRetryRecording } = snapshot;
  const look = lookOf(snapshot, noSound);
  const problem = notice ? PROBLEMS[notice] : undefined;
  const offline = phase === 'lost-connection' && !online;
  return {
    label: phase === 'lost-connection' ? lostLabel(notice) : look.label,
    tone: problem && look.tone === 'muted' ? 'fail' : look.tone,
    detail: offline ? 'You are offline. Try again once you are back online.' : (problem?.text ?? look.detail ?? null),
    fix: (offline ? undefined : problem?.fix) ?? FIXES[phase] ?? null,
    retry: canRetryRecording ? 'recording' : RESUMABLE.has(phase) ? 'resume' : null,
  };
}

export const ENDINGS: Record<
  Exclude<VoiceEnd, 'replaced'>,
  { readonly title: string; readonly description: string }
> = {
  quiet: { title: 'Voice ended', description: 'Nobody spoke for a while. The agent keeps working.' },
  'access-lost': { title: 'Voice ended', description: 'You no longer have access to this chat.' },
  'chat-ended': { title: 'Voice ended', description: 'Its session was archived or deleted.' },
  'microphone-lost': {
    title: 'Voice ended',
    description: 'The microphone was disconnected. What you said until then is in the message box.',
  },
  'not-allowed': {
    title: 'Voice is off for shared bots',
    description: 'The project’s owner has not allowed it.',
  },
  'audience-changed': {
    title: 'Voice ended',
    description: 'The people who can read this chat changed. Your words are in the message box.',
  },
};
