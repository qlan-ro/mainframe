'use client';

/**
 * What Enter does while the agent works (C9): the user's setting, unless the
 * chat's agent cannot take a message mid-turn, when both choices queue.
 */
import { adapterCanSteer } from '@qlan-ro/mainframe-client-core/controller/can-steer';
import { useAdapters } from '@/store/adapters';
import { useUiPrefs, type EnterWhileRunning } from '@/store/ui-prefs';
import { useChatExtrasSelector } from '../../runtime/chat-extras';

export function useCanSteer(): boolean {
  const adapterId = useChatExtrasSelector((extras) => extras?.state.chatConfig?.adapterId);
  const adapters = useAdapters();
  return adapterCanSteer(adapters, adapterId);
}

export function useEnterMode(): EnterWhileRunning {
  const preferred = useUiPrefs((s) => s.enterWhileRunning);
  const canSteer = useCanSteer();
  return canSteer ? preferred : 'queue';
}
