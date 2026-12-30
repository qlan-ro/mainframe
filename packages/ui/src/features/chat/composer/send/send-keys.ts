import { isMacPlatform } from '@/features/shortcuts/platform';

export type SendKeys = Pick<KeyboardEvent, 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>;

/** ⇧⌘ or Ctrl+Shift, with Enter: the side chat gets it. */
export const isAskSide = ({ shiftKey, metaKey, ctrlKey }: SendKeys) =>
  shiftKey && (isMacPlatform() ? metaKey : ctrlKey);
