import { useState } from 'react';
import { Button, RowActions } from '@/components/ui/button';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import type { WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { requestConfirm } from '@/lib/confirm-bridge';
import { removeVoiceKey } from '@/features/voice/voice-client';
import { voiceEngine } from '@/features/voice/voice-session';
import { workerInSentence } from '@/lib/daemon/local-target';
import { SettingRow } from '../shared/SettingRow';
import { KeyDialog } from './KeyDialog';
import { useVoiceKeys, workerFailure, type KeyState, type VoiceKeyRow } from './use-voice-keys';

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

const askRemove = (worker: WorkerChoice, anchor: HTMLElement) =>
  requestConfirm({
    anchor,
    worker: null,
    title: 'Remove voice key?',
    name: worker.label,
    body:
      worker.id === LOCAL_WORKER
        ? 'Voice conversations on this Mac need a key again. A running one ends. Reading aloud keeps working. A phone that used this key then uses the key of another paired worker, if there is one.'
        : `A phone connected to ${workerInSentence(worker.label)} then uses the key of another paired worker, if there is one.`,
    action: () => remove(worker),
    confirmLabel: 'Remove key',
    pendingLabel: 'Removing…',
    destructive: true,
    testid: 'voice-key-remove-dialog',
  });

interface RowProps extends VoiceKeyRow {
  check: () => void;
  enter: () => void;
}

function KeyRow({ worker, state, check, enter }: RowProps) {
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
          <Button variant="outline" data-testid={`${id}-add`} onClick={enter}>
            Add key…
          </Button>
        )}
        {kind === 'set' && (
          <RowActions>
            <Button size="xs" variant="ghost" data-testid={`${id}-replace`} onClick={enter}>
              Replace…
            </Button>
            <Button
              size="xs"
              variant="ghost"
              data-testid={`${id}-remove`}
              onClick={(event) => void askRemove(worker, event.currentTarget).then((removed) => removed && check())}
            >
              Remove…
            </Button>
          </RowActions>
        )}
        {(kind === 'failed' || kind === 'unasked') && (
          <Button variant="outline" data-testid={`${id}-check`} onClick={check}>
            {kind === 'failed' ? 'Try again' : 'Check key'}
          </Button>
        )}
      </span>
    </SettingRow>
  );
}

export function VoiceKeys() {
  const { rows, check } = useVoiceKeys();
  const [entering, setEntering] = useState<WorkerChoice | null>(null);
  return (
    <div className="divide-y divide-border">
      {rows.map((row) => (
        <KeyRow
          key={row.worker.id}
          {...row}
          check={() => void check(row.worker)}
          enter={() => setEntering(row.worker)}
        />
      ))}
      {entering && <KeyDialog worker={entering} saved={() => void check(entering)} close={() => setEntering(null)} />}
    </div>
  );
}
