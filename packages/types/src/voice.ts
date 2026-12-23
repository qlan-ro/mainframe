/** Live talks over WebRTC. Exact records one message at a time and reads replies word for word. */
export type VoiceMode = 'live' | 'exact';

/** Every failure code the daemon's `/api/voice` routes answer with. */
export const VOICE_ERROR_CODES = [
  'voice_access_denied',
  'voice_no_key',
  'voice_key_store',
  'voice_invalid_request',
  'voice_recording_too_large',
  'voice_recording_too_long',
  'voice_unsupported_audio',
  'voice_session_not_found',
  'voice_key_rejected',
  'voice_quota_exceeded',
  'voice_rate_limited',
  'voice_model_unavailable',
  'voice_provider_refused',
  'voice_provider_unavailable',
  'voice_provider_timeout',
] as const;

export type VoiceErrorCode = (typeof VOICE_ERROR_CODES)[number];

/** `GET /api/voice/status`. It says whether a key is set, never what it is. */
export interface VoiceStatus {
  hasKey: boolean;
  activeSessionId: string | null;
  liveLimitMs: number;
  maxRecordingBytes: number;
  maxRecordingMs: number;
}

/** `PUT /api/voice/key`. The daemon keeps it in memory until it is cleared or the daemon exits. */
export interface VoiceKeyInput {
  key: string;
}

/** `POST /api/voice/live`. The daemon chooses the model, instructions and events; it refuses other fields. */
export interface VoiceLiveInput {
  sdp: string;
}

export interface VoiceLiveSession {
  sessionId: string;
  /** The SDP answer for the device's peer connection. */
  sdp: string;
  model: string;
}

/** `POST /api/voice/transcriptions`. The daemon never writes the recording to disk. */
export interface VoiceRecording {
  /** Base64. */
  audio: string;
  mediaType: string;
  durationMs: number;
}

export interface VoiceTranscription {
  text: string;
}
