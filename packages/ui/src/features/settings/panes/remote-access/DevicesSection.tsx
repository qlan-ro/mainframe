import { useState, useEffect, useCallback } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, RowActions } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { StateRow } from '@/features/shared/StateRow';
import { SettingRow } from '../shared/SettingRow';
import { requestConfirm } from '@/lib/confirm-bridge';
import { getDevices, removeDevice } from '../../../../lib/api/remote-access';
import type { Device } from '@qlan-ro/mainframe-types';

interface DevicesSectionProps {
  port: number;
}

export function DevicesSection({ port }: DevicesSectionProps): React.ReactElement {
  const { devices, loadFailed, load, remove } = useDevices(port);

  return (
    <div data-testid="settings-remote-access-devices-section">
      {loadFailed ? (
        <StateRow
          state="failed"
          message="Couldn’t load paired devices"
          reason="Mainframe didn’t answer"
          onRetry={load}
          testId="remote-access-devices-retry"
        />
      ) : devices === null ? (
        <StateRow
          state="loading"
          message="Loading devices…"
          onRetry={load}
          testId="remote-access-devices-loading-retry"
        />
      ) : devices.length === 0 ? (
        <StateRow state="empty" message="No paired devices" />
      ) : (
        devices.map((device) => (
          <DeviceRow key={device.deviceId} device={device} onRemove={(anchor) => void remove(device, anchor)} />
        ))
      )}
    </div>
  );
}

function useDevices(port: number) {
  /** null until the daemon first answers. */
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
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
    async ({ deviceId, deviceName }: Device, anchor: HTMLElement) => {
      const removed = await requestConfirm({
        anchor,
        title: 'Remove device?',
        name: deviceName,
        body: 'It loses access to Mainframe until you pair it again.',
        action: () => removeDevice(port, deviceId),
        confirmLabel: 'Remove device',
        pendingLabel: 'Removing…',
        destructive: true,
        testid: 'remote-access-device-remove-confirm',
      });
      if (removed) setDevices((prev) => prev && prev.filter((d) => d.deviceId !== deviceId));
    },
    [port],
  );

  return { devices, loadFailed, load, remove };
}

function pairedWhen(createdAt: string) {
  const date = new Date(createdAt);
  return Date.now() - date.getTime() < 60_000 ? 'just now' : date.toLocaleDateString();
}

function DeviceRow({
  device,
  onRemove,
}: {
  device: Device;
  onRemove: (anchor: HTMLElement) => void;
}): React.ReactElement {
  return (
    <SettingRow label={device.deviceName} description={`Paired ${pairedWhen(device.createdAt)}`}>
      <RowActions>
        <Hint label="Remove device">
          <Button
            variant="ghost"
            size="icon"
            data-testid={`remote-access-device-remove-${device.deviceId}`}
            onClick={(event) => onRemove(event.currentTarget)}
            aria-label={`Remove ${device.deviceName}`}
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 />
          </Button>
        </Hint>
      </RowActions>
    </SettingRow>
  );
}
