import { loadOnOpen } from '@/lib/load-on-open';

/** `CreateProjectDialog`, loaded when it is needed. */
export const CreateProjectOnOpen = loadOnOpen(
  () => import('./CreateProjectDialog').then((m) => m.CreateProjectDialog),
  ({ close }) => close(),
);
