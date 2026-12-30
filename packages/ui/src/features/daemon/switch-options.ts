import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import type { LeftDraft } from '@/features/sessions/new-thread/draft-carry';

export interface SwitchOptions {
  /**
   * Takes the new session on screen to the other worker, because the person chose that: when something is
   * `written` in it, or `always`. Otherwise it waits on its own worker, like every other unsent message.
   */
  carry?: 'written' | 'always';
  /** Takes the draft back to a place it left, with what stayed there. */
  backTo?: LeftDraft;
  /** Asked right before the switch: false once the person has picked something else. */
  isCurrent?: () => boolean;
  /** The switch is happening, with what a draft that goes along left behind. */
  onLeave?: (left: LeftDraft | undefined) => void;
}

export type DaemonSwitch = (target: DaemonTarget, options?: SwitchOptions) => Promise<void>;
