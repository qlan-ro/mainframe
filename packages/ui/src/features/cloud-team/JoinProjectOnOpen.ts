import { loadOnOpen } from '@/lib/load-on-open';
import type { JoinProjectDialogProps } from './JoinProjectDialog';

/** `JoinProjectDialog`, loaded when it is needed. */
export const JoinProjectOnOpen = loadOnOpen<JoinProjectDialogProps>(
  () => import('./JoinProjectDialog').then((m) => m.JoinProjectDialog),
  ({ close }) => close(),
);
