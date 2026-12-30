import { Calendar, Globe, Zap, type LucideIcon } from 'lucide-react';
import type { AutomationTrigger } from '../contract';

export const TRIGGER_META: Record<AutomationTrigger['kind'], { icon: LucideIcon; label: string }> = {
  schedule: { icon: Calendar, label: 'On a schedule' },
  event: { icon: Zap, label: 'When something happens' },
  webhook: { icon: Globe, label: 'Webhook' },
};
