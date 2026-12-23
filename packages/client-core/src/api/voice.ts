import {
  VOICE_ERROR_CODES,
  type VoiceErrorCode,
  type VoiceKeyInput,
  type VoiceLiveInput,
  type VoiceLiveSession,
  type VoiceRecording,
  type VoiceStatus,
  type VoiceTranscription,
} from '@qlan-ro/mainframe-types';
import { ApiRequestError, type createHttpClient } from './http';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

/**
 * The daemon's voice routes. A local daemon needs the app's voice token as the client's bearer token
 * (`local_voice_token` in `mainframe-runtime`), a remote one the paired device's.
 */
export function createVoiceApi(http: Http) {
  const base = () => `${http.apiBase()}/api/voice`;
  return {
    status: () => http.request<VoiceStatus>('GET', `${base()}/status`),
    setKey: (input: VoiceKeyInput) => http.requestEmpty('PUT', `${base()}/key`, input),
    clearKey: () => http.requestEmpty('DELETE', `${base()}/key`),
    startLive: (input: VoiceLiveInput) => http.request<VoiceLiveSession>('POST', `${base()}/live`, input),
    endLive: (sessionId: string) => http.requestEmpty('DELETE', `${base()}/live/${encodeURIComponent(sessionId)}`),
    transcribe: (recording: VoiceRecording) =>
      http.request<VoiceTranscription>('POST', `${base()}/transcriptions`, recording),
  };
}

export type VoiceApi = ReturnType<typeof createVoiceApi>;

export function voiceErrorCode(error: unknown): VoiceErrorCode | undefined {
  if (!(error instanceof ApiRequestError)) return undefined;
  return VOICE_ERROR_CODES.find((code) => code === error.code);
}
