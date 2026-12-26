import { Check, Circle, CircleHelp, Clock, Minus, TriangleAlert } from 'lucide-react';
import type { AutomationRunStatus, AutomationStepStatus } from '../contract';

export type RowState = AutomationStepStatus | 'upcoming' | 'unstarted' | 'attention';

export const RUN_STATUS_LABEL: Record<AutomationRunStatus, string> = {
  running: 'Running',
  waiting: 'Waiting',
  succeeded: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** `attention` has no word here: it is named by what it asks for. */
export const STEP_STATUS_META = {
  running: { label: 'Running', iconClass: 'text-live', Icon: null },
  waiting: { label: 'Waiting', iconClass: 'text-muted-foreground', Icon: Clock },
  attention: { label: null, iconClass: 'text-warning', Icon: CircleHelp },
  succeeded: { label: 'Succeeded', iconClass: 'text-success', Icon: Check },
  failed: { label: 'Failed', iconClass: 'text-fail', Icon: TriangleAlert },
  skipped: { label: 'Skipped', iconClass: 'text-muted-foreground', Icon: Minus },
  upcoming: { label: 'Upcoming', iconClass: 'text-muted-foreground', Icon: Circle },
  unstarted: { label: 'Not started', iconClass: 'text-muted-foreground', Icon: Circle },
};
