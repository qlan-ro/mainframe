import { Check, Circle, CircleHelp, Clock, Minus, TriangleAlert } from 'lucide-react';
import type { AutomationStepStatus } from '../contract';
export type RowState = AutomationStepStatus | 'upcoming' | 'attention';
export const STEP_STATUS_META = {
  running: { label: 'Running', iconClass: 'text-live', Icon: null },
  waiting: { label: 'Waiting', iconClass: 'text-muted-foreground', Icon: Clock },
  attention: { label: 'Needs you', iconClass: 'text-warning', Icon: CircleHelp },
  succeeded: { label: 'Succeeded', iconClass: 'text-success', Icon: Check },
  failed: { label: 'Failed', iconClass: 'text-fail', Icon: TriangleAlert },
  skipped: { label: 'Skipped', iconClass: 'text-muted-foreground', Icon: Minus },
  upcoming: { label: 'Upcoming', iconClass: 'text-muted-foreground', Icon: Circle },
};
