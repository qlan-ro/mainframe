import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { withDaemon } from '../../lib/daemon-http';
import { Group, GroupRow } from '../ui/group';

async function previews(enabled?: boolean) {
  return withDaemon(async (http) => {
    const url = http.apiBase() + '/api/device/request-previews';
    const value = await http.request<{ enabled: boolean }>(
      enabled === undefined ? 'GET' : 'PUT',
      url,
      enabled === undefined ? undefined : { enabled },
    );
    if (typeof value?.enabled !== 'boolean') throw new Error('Request previews unavailable');
    return value.enabled;
  });
}

export function RequestPreviews() {
  const [enabled, setEnabled] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let current = true;
    void previews()
      .then((value) => {
        if (current) setEnabled(value);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  if (enabled === undefined) return null;
  const save = (value: boolean) => {
    setSaving(true);
    void previews(value)
      .then(setEnabled)
      .catch(() => Alert.alert('Could not save request previews', 'Check the worker connection and try again.'))
      .finally(() => setSaving(false));
  };
  return (
    <Group footer="Session names, commands, questions and file names pass through Expo and Apple or Google. They may appear on your lock screen. With this off, notifications can still include the names of delegated sessions and an agent’s last message.">
      <GroupRow
        label="Show request details on this phone"
        toggle
        toggleDisabled={saving}
        toggleValue={enabled}
        onToggleChange={save}
        last
      />
    </Group>
  );
}
