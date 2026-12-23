import { useState, useEffect, useCallback } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { Label } from '@/components/ui/label';
import { LoadError, LoadingLine } from '../shared/LoadState';
import { SaveError, saveErrorMessage } from '../shared/SaveError';
import { requestConfirm } from '@/lib/confirm-bridge';
import { getDevices, removeDevice } from '../../../../lib/api/remote-access';
import type { Device } from '@qlan-ro/mainframe-types';

interface DevicesSectionProps {
  port: number;
}

export function DevicesSection({ port }: DevicesSectionProps): React.ReactElement {
  const { devices, loadFailed, removeError, load, remove } = useDevices(port);

  return (
    <div data-testid="settings-remote-access-devices-section" className="flex flex-col gap-3">
      <Label className="text-xs font-medium text-muted-foreground">Paired Devices</Label>
      {loadFailed ? (
        <LoadError message="Could not load paired devices." onRetry={load} testId="remote-access-devices-retry" />
      ) : devices === null ? (
        <LoadingLine label="Loading devices…" />
      ) : devices.length === 0 ? (
        <p className="text-xs text-muted-foreground">No paired devices.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {devices.map((device) => (
            <DeviceRow key={device.deviceId} device={device} onRemove={(target) => void remove(target)} />
          ))}
        </div>
      )}
      <SaveError message={removeError} />
    </div>
  );
}

function useDevices(port: number) {
  /** null until the daemon first answers. */
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadFailed(false);
    getDevices(port)
      .then(setDevices)
      .catch((err: unknown) => {
        console.warn('[settings/DevicesSection] failed to load devices', err);
        setLoadFailed(true);
      });
  }, [port]);

  useEffect(load, [load]);

  const remove = useCallback(
    async ({ deviceId, deviceName }: Device) => {
      setRemoveError(null);
      const confirmed = await requestConfirm({
        title: `Remove ${deviceName}?`,
        body: 'It loses access to Mainframe until you pair it again.',
        confirmLabel: 'Remove',
        destructive: true,
        testid: 'remote-access-device-remove-confirm',
      });
      if (!confirmed) return;
      setDevices((prev) => prev && prev.filter((d) => d.deviceId !== deviceId));
      try {
        await removeDevice(port, deviceId);
      } catch (err) {
        console.warn('[settings/DevicesSection] failed to remove device', err);
        setRemoveError(`Could not remove ${deviceName}: ${saveErrorMessage(err)}`);
        load();
      }
    },
    [port, load],
  );

  return { devices, loadFailed, removeError, load, remove };
}

function DeviceRow({ device, onRemove }: { device: Device; onRemove: (device: Device) => void }): React.ReactElement {
  return (
    <div className="flex items-center justify-between p-2.5 bg-card border border-border rounded-md">
      <div>
        <span className="text-xs text-foreground">{device.deviceName}</span>
        <span className="text-xs text-muted-foreground ml-2">{new Date(device.createdAt).toLocaleDateString()}</span>
      </div>
      <Hint label="Remove device">
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid={`remote-access-device-remove-${device.deviceId}`}
          onClick={() => onRemove(device)}
          aria-label={`Remove ${device.deviceName}`}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 />
        </Button>
      </Hint>
    </div>
  );
}
