import { useCallback, useEffect, useState } from 'react';
import { StateRow } from '@/features/shared/StateRow';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost } from '@/lib/host';
import { ToggleRow } from '../shared/ToggleRow';

function useKeepAwake() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    if (getActiveDaemon().kind !== 'local') return;
    return getHost()
      .keepAwake()
      .then(
        (value) => {
          setEnabled(value);
          setFailed(false);
        },
        () => setFailed(true),
      );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(next: boolean) {
    setSaving(true);
    setFailed(false);
    try {
      setEnabled(await getHost().keepAwake(next));
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return { enabled, failed, saving, load, save };
}

export function KeepAwake() {
  const { enabled, failed, saving, load, save } = useKeepAwake();
  if (enabled === null)
    return failed ? (
      <StateRow
        state="failed"
        message="Couldn’t load the sleep setting"
        reason="Mainframe didn’t respond"
        onRetry={load}
        testId="remote-access-awake-retry"
      />
    ) : null;
  return (
    <ToggleRow
      label="Keep this Mac awake"
      description="A sleeping Mac can’t be reached. Works while the tunnel runs and the Mac is plugged in."
      checked={enabled}
      disabled={saving}
      error={failed ? 'Try again.' : null}
      onChange={save}
      testId="remote-access-keep-awake"
    />
  );
}
