import { useEffect, useState } from 'react';
import type { UpdateChannel } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { getUpdateChannel, saveUpdateChannel } from '@/lib/api/update-channel';
import { recheckAppUpdate } from '@/store/app-update';
import { PickerRow } from '../shared/PickerRow';
import { saveErrorMessage } from '../shared/SaveError';
import { SettingRow } from '../shared/SettingRow';

const HELP = 'Pre-release gets new versions earlier, before they are fully tested.';
const CHANNELS: { id: UpdateChannel; label: string; description: string }[] = [
  { id: 'stable', label: 'Stable', description: 'Gets new versions once they are fully tested.' },
  {
    id: 'prerelease',
    label: 'Pre-release (RC)',
    description: 'Gets new versions earlier, before they are fully tested.',
  },
];

function useUpdateChannel() {
  const [channel, setChannel] = useState<UpdateChannel>();
  const [unread, setUnread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    getUpdateChannel().then(
      (saved) => live && setChannel(saved),
      () => live && setUnread(true),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  function retry() {
    setUnread(false);
    setAttempt((n) => n + 1);
  }
  async function choose(next: UpdateChannel) {
    setError(null);
    try {
      await saveUpdateChannel(next);
      setChannel(next);
      recheckAppUpdate();
    } catch (reason) {
      console.warn('[settings/UpdateChannelRow]', reason);
      setError(saveErrorMessage(reason));
    }
  }
  return { channel, unread, error, retry, choose };
}

export function UpdateChannelRow() {
  const { channel, unread, error, retry, choose } = useUpdateChannel();
  if (unread)
    return (
      <SettingRow
        label="Channel"
        description={
          <span role="alert" className="text-fail">
            Couldn’t read the channel from Mainframe on this computer.
          </span>
        }
      >
        <Button variant="outline" size="xs" data-testid="settings-updates-channel-retry" onClick={retry}>
          Retry
        </Button>
      </SettingRow>
    );
  return (
    <PickerRow
      label="Channel"
      description={HELP}
      error={error}
      options={channel ? CHANNELS : [{ id: 'loading', label: 'Loading…' }]}
      current={channel ?? 'loading'}
      disabled={!channel}
      prefix="settings-updates-channel"
      onSelect={(next) => {
        if (next !== 'loading') void choose(next);
      }}
    />
  );
}
