import { useEffect, useState } from 'react';
import { Group, GroupRow } from '../ui/group';
import { getGeneralSettings, updateGeneralSettings } from '../../lib/api';
import { useServersStore } from '../../store/servers';

/** The server's own setting, shared with the desktop: shown once the active server says how it stands. */
export function HtmlPreviewsGroup() {
  const activeId = useServersStore((s) => s.activeId);
  const connected = useServersStore((s) => (activeId ? s.status[activeId] === 'connected' : false));
  const [known, setKnown] = useState<{ server: string; enabled: boolean }>();
  useEffect(() => {
    if (!activeId || !connected) return;
    let stale = false;
    void getGeneralSettings().then(
      ({ autoHtmlPreviews }) => !stale && setKnown({ server: activeId, enabled: autoHtmlPreviews }),
      (error: unknown) => console.warn('[settings] HTML previews', error),
    );
    return () => {
      stale = true;
    };
  }, [activeId, connected]);
  if (!activeId || known?.server !== activeId) return null;

  const change = (enabled: boolean) => {
    setKnown({ server: activeId, enabled });
    updateGeneralSettings({ autoHtmlPreviews: enabled }).catch((error: unknown) => {
      console.warn('[settings] HTML previews', error);
      setKnown((current) => (current?.server === activeId ? { server: activeId, enabled: !enabled } : current));
    });
  };
  return (
    <Group
      testID="settings-html-previews-group"
      footer="HTML files an agent writes or links appear in the chat, and draw while they are written. When off, tap a file to open it. Applies to every device on this server."
    >
      <GroupRow
        testID="settings-auto-html-previews"
        label="Show HTML files in the chat"
        toggle
        toggleValue={known.enabled}
        onToggleChange={change}
        last
      />
    </Group>
  );
}
