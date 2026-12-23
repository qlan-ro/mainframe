import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import type { WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { ConfirmDialog } from '@/features/projects/settings/ConfirmDialog';
import { removeVoiceKey } from '@/features/voice/voice-client';
import { voiceEngine } from '@/features/voice/voice-session';
import { workerInSentence } from '@/lib/daemon/local-target';
import { SettingRow } from '../shared/SettingRow';
import { KeyDialog } from './KeyDialog';
import { useVoiceKeys, workerFailure, type KeyState, type VoiceKeyRow } from './use-voice-keys';

type Opened = { readonly kind: 'key' | 'remove'; readonly worker: WorkerChoice };

const TEXT: Record<Exclude<KeyState['kind'], 'failed' | 'refused'>, string> = {
  checking: 'Checking…',
  set: 'Key set',
  none: 'No key',
  unasked: 'Not connected. Checking opens its SSH connection.',
};

async function remove(worker: WorkerChoice): Promise<void> {
  // A conversation here runs on this key.
  if (worker.id === LOCAL_WORKER) await voiceEngine.end();
  try {
    await removeVoiceKey(worker.id);
  } catch (error) {
    console.warn('[voice] key not removed', worker.id, error);
    throw new Error(workerFailure(error, worker) ?? 'The key was not removed. Try again.');
  }
}

interface RowProps extends VoiceKeyRow {
  check: () => void;
  open: (kind: Opened['kind']) => void;
}

function KeyRow({ worker, state, check, open }: RowProps) {
  const id = `voice-key-${worker.id}`;
  const { kind } = state;
  return (
    <SettingRow
      label={worker.label}
      testId={id}
      description={
        <span role="status" className={'reason' in state ? 'text-fail' : undefined}>
          {'reason' in state ? state.reason : TEXT[state.kind]}
        </span>
      }
    >
      <span className="flex shrink-0 items-center gap-1.5">
        {kind === 'none' && (
          <Button size="sm" variant="outline" data-testid={`${id}-add`} onClick={() => open('key')}>
            Add key…
          </Button>
        )}
        {kind === 'set' && (
          <>
            <Button size="sm" variant="outline" data-testid={`${id}-replace`} onClick={() => open('key')}>
              Replace…
            </Button>
            <Button size="sm" variant="outline" data-testid={`${id}-remove`} onClick={() => open('remove')}>
              Remove…
            </Button>
          </>
        )}
        {(kind === 'failed' || kind === 'unasked') && (
          <Button size="sm" variant="outline" data-testid={`${id}-check`} onClick={check}>
            {kind === 'failed' ? 'Try again' : 'Check key'}
          </Button>
        )}
      </span>
    </SettingRow>
  );
}

export function VoiceKeys() {
  const { rows, check } = useVoiceKeys();
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = () => setOpened(null);
  return (
    <div className="divide-y divide-border">
      {rows.map((row) => (
        <KeyRow
          key={row.worker.id}
          {...row}
          check={() => void check(row.worker)}
          open={(kind) => setOpened({ kind, worker: row.worker })}
        />
      ))}
      {opened?.kind === 'key' && (
        <KeyDialog worker={opened.worker} saved={() => void check(opened.worker)} close={close} />
      )}
      {opened?.kind === 'remove' && (
        <ConfirmDialog
          title={`Remove the voice key from ${workerInSentence(opened.worker.label)}?`}
          action="Remove key"
          testId="voice-key-remove-dialog"
          confirm={async () => {
            await remove(opened.worker);
            void check(opened.worker);
          }}
          close={close}
        >
          {opened.worker.id === LOCAL_WORKER
            ? 'Voice conversations on this Mac need a key again. A running one ends. Reading aloud keeps working. A phone that used this key then uses the key of another paired worker, if there is one.'
            : `A phone connected to ${workerInSentence(opened.worker.label)} then uses the key of another paired worker, if there is one.`}
        </ConfirmDialog>
      )}
    </div>
  );
}
