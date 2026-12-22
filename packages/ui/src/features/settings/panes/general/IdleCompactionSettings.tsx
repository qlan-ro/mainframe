import { useSettingsStore } from '@/store/settings';
import { GeneralToggle } from '../shared/GeneralToggle';

export function IdleCompactionSettings({ port }: { port: number }) {
  const checked = useSettingsStore((s) => s.general.idleCompaction.enabled);
  return (
    <GeneralToggle
      port={port}
      label="Compact idle chats"
      description="Summarize long idle chats before the provider's prompt cache expires, so returning is cheaper."
      checked={checked}
      patch={(enabled) => ({ idleCompaction: { enabled } })}
      testId="idle-compaction-enabled"
    />
  );
}
