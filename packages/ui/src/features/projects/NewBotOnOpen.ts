import { loadOnOpen } from '@/lib/load-on-open';

/** `NewBotDialog`, loaded when it is needed. */
export const NewBotOnOpen = loadOnOpen(
  () => import('./NewBotDialog').then((m) => m.NewBotDialog),
  ({ close }) => close(),
);
