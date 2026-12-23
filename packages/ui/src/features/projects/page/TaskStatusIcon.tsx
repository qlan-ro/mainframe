import { CheckCircle2, CircleDashed, CircleDot } from 'lucide-react';
import type { CloudIssue } from '@qlan-ro/mainframe-client-core/api/cloud';
import { ISSUE_STATUS_LABELS } from '../../cloud-team/cloud-errors';

const ICONS = {
  open: { Icon: CircleDashed, tone: 'text-muted-foreground' },
  in_progress: { Icon: CircleDot, tone: 'text-live' },
  done: { Icon: CheckCircle2, tone: 'text-success' },
};

export function TaskStatusIcon({ status }: { status: CloudIssue['status'] }) {
  const { Icon, tone } = ICONS[status];
  return <Icon role="img" aria-label={ISSUE_STATUS_LABELS[status]} className={`size-4 shrink-0 ${tone}`} />;
}
