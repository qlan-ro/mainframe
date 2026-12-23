import { AppState } from 'react-native';
import type { Speech, VoiceClock, VoiceMedia } from '@qlan-ro/mainframe-client-core/voice/ports';
import type { VoiceRoute } from '../../modules/voice-audio';
import type { SystemSpeech } from './platform';
import type { PhoneSignals } from './voice-guards';

type Platform = typeof import('./platform');

let loaded: Platform | undefined;
let systemSpeech: SystemSpeech | undefined;

/** The native audio code starts only once voice is used. */
async function platform(): Promise<Platform> {
  loaded ??= await import('./platform');
  return loaded;
}

export const media: VoiceMedia = {
  connect: async (events) => (await platform()).connectLive(events),
  record: async () => (await platform()).startRecording(),
};

export const speech: Speech = {
  async read(text) {
    const { SystemSpeech } = await platform();
    systemSpeech ??= new SystemSpeech();
    await systemSpeech.read(text);
  },
  stop: () => systemSpeech?.stop(),
};

export const clock: VoiceClock = {
  now: () => Date.now(),
  schedule(run, delayMs) {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  },
};

const failed = (error: unknown) => console.warn('[voice] the audio session refused', error);

export const audioRoute = {
  read: async (): Promise<VoiceRoute> => (await platform()).audio.route(),
  setSpeaker: async (on: boolean) => (await platform()).audio.setSpeaker(on).catch(failed),
  /** Takes the sound back after a call. */
  resume: async () => (await platform()).audio.resume().catch(failed),
};

/** Listens to the phone for one session. `onRoute` also hears every new route. */
export async function phoneSignals(onRoute: (route: VoiceRoute) => void): Promise<PhoneSignals> {
  const { audio } = await platform();
  return {
    onInterruption(listener) {
      const subscription = audio.addListener('interruption', ({ began }) => listener(began));
      return () => subscription.remove();
    },
    onRoute(listener) {
      const subscription = audio.addListener('route', ({ lostHeadset, ...route }) => {
        onRoute(route);
        listener(lostHeadset);
      });
      return () => subscription.remove();
    },
    onAway(listener) {
      let away = false;
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'background' && !away) listener((away = true));
        if (state === 'active' && away) listener((away = false));
      });
      return () => subscription.remove();
    },
    holdBackground: () => void audio.holdBackground().catch(failed),
    releaseBackground: () => void audio.releaseBackground().catch(failed),
  };
}
