import { loadOnOpen } from '@/lib/load-on-open';

export const IssueCreateDialog = loadOnOpen(
  () => import('./IssueCreateDialog').then((m) => m.IssueCreateDialog),
  ({ onOpenChange }) => onOpenChange(false),
);
export const IssueDetailDialog = loadOnOpen(
  () => import('./IssueDetailDialog').then((m) => m.IssueDetailDialog),
  ({ onOpenChange }) => onOpenChange(false),
);
