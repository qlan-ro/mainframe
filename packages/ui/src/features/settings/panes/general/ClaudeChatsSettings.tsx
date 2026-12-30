import { useEffect, useState } from 'react';
import { CLAUDE_CHATS_ALWAYS, type ClaudeChats } from '@qlan-ro/mainframe-types';
import { roundDiskSize } from '@/features/disk/disk-size';
import { keepClaudeChats, readClaudeChats } from '@/lib/api/disk';
import { errorMessage } from '@/lib/error-message';
import { PickerRow } from '../shared/PickerRow';
import { SettingRow } from '../shared/SettingRow';
import { keptAlways, keptFor } from './claude-chats';

const LABEL = 'Keep Claude’s sessions';
export const CLAUDE_CHATS_KEYWORDS = `${LABEL} transcript retention delete 30 days 1 year always cleanup`;

const OFFERED = [
  { id: '30', label: '30 days', description: 'Claude’s own rule.' },
  { id: '365', label: '1 year', description: 'Old sessions stay within reach, then go.' },
  { id: String(CLAUDE_CHATS_ALWAYS), label: 'Always', description: 'No session goes by itself.' },
];

/** The three choices, and the number of days the person wrote into Claude's settings themselves. */
function options(days: number) {
  if (OFFERED.some(({ id }) => id === String(days))) return OFFERED;
  if (days === 0) return [{ id: '0', label: 'Not valid', description: 'Set in Claude’s settings.' }, ...OFFERED];
  return [{ id: String(days), label: keptFor(days), description: 'Set in Claude’s settings.' }, ...OFFERED];
}

function useClaudeChats(port: number) {
  const [chats, set] = useState<ClaudeChats>();
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    let live = true;
    const read = (size: boolean) =>
      readClaudeChats(port, size).then(
        (answer) => live && set(answer),
        (error: unknown) => live && setFailed(errorMessage(error)),
      );
    // The choice shows at once; measuring thousands of chats takes longer.
    void read(false).then(() => live && read(true));
    return () => {
      live = false;
    };
  }, [port]);
  return { chats, failed, set };
}

function ruleFor(days: number) {
  if (days === 0) return 'The number in Claude’s settings isn’t valid. Choose how long to keep sessions.';
  return keptAlways(days) ? 'No session goes by itself.' : `A session goes ${keptFor(days)} after its last use.`;
}

export function ClaudeChatsSettings({ port }: { port: number }) {
  const { chats, failed, set } = useClaudeChats(port);
  const [pending, setPending] = useState<number>();
  const [error, setError] = useState<string | null>(null);
  if (!chats)
    return <SettingRow label={LABEL} description={failed ? undefined : 'Reading Claude’s settings…'} error={failed} />;
  const days = pending ?? chats.keepDays;

  async function save(keepDays: number) {
    setPending(keepDays);
    setError(null);
    try {
      await keepClaudeChats(port, keepDays);
      set((now) => now && { ...now, keepDays });
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(undefined);
    }
  }
  const rule = ruleFor(days);
  return (
    <PickerRow
      label={LABEL}
      line={chats.bytes ? `${rule} They take ${roundDiskSize(chats.bytes)} now.` : rule}
      options={options(days)}
      current={String(days)}
      prefix="claude-chats"
      disabled={pending !== undefined}
      error={error}
      onSelect={(id) => Number(id) !== days && void save(Number(id))}
    />
  );
}
