import { CloudOffIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useSharedWork } from './workspace';

export const CLOUD_AWAY = 'Couldn’t reach Mainframe Cloud. What you write stays here until you can send it.';

/** Whether shared content on screen is only what Cloud last confirmed. */
export const useCloudAway = () => !!useSharedWork()?.offline;

/** In a dialog over shared content, which stays open during an outage. */
export function CloudAway() {
  if (!useCloudAway()) return null;
  return (
    <Alert role="status" data-testid="cloud-away">
      <CloudOffIcon />
      <AlertDescription>{CLOUD_AWAY}</AlertDescription>
    </Alert>
  );
}
