import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { MV_LIGHT, MV_ADAPTERS, MV_MONO } from '../../theme/tokens';
import { updateProviderCli } from '../../lib/api';
import { copyText } from '../../lib/copy';
import {
  MANUAL_PERMISSION_LEAD,
  MANUAL_UNKNOWN_LEAD,
  UPDATE_SUCCEEDED_NOTE,
  tailLines,
} from '../../lib/cli-update-format';
import { applyProviderCliUpdateStarted } from '../../store/cli-update';

const OUTPUT_TAIL_LINES = 12;

function OutputBox({ id, output }: { id: string; output: string }) {
  if (!output.trim()) return null;
  return (
    <View testID={`settings-${id}-cli-output`} className="mt-2 rounded-lg bg-mv-chip-bg px-2.5 py-2">
      <Text className="text-mv-12 text-mv-text-3" style={{ fontFamily: MV_MONO }}>
        {tailLines(output, OUTPUT_TAIL_LINES)}
      </Text>
    </View>
  );
}

function ManualCommand({ id, lead, command }: { id: string; lead: string; command: string }) {
  return (
    <View className="mt-2">
      <Text className="text-mv-13 text-mv-text-3">{lead}</Text>
      <Pressable
        testID={`settings-${id}-cli-manual-command`}
        accessibilityRole="button"
        accessibilityLabel={`Copy command ${command}`}
        onPress={() => void copyText(command, 'Command copied')}
        className="mt-1.5 min-h-11 flex-row items-center rounded-lg bg-mv-chip-bg px-2.5 py-2"
      >
        <Text numberOfLines={2} className="flex-1 text-mv-12 text-mv-text" style={{ fontFamily: MV_MONO }}>
          {command}
        </Text>
        <Text className="pl-2 text-mv-13 font-semibold text-mv-accent">Copy</Text>
      </Pressable>
    </View>
  );
}

/**
 * One provider CLI: a line with its version, and a button only when there is an update. It runs
 * on the daemon host; this row only starts it and renders the run state `provider.cli.updated`
 * streams into the store.
 */
export function ProviderCliRow({ status }: { status: ProviderCliStatus }) {
  const id = status.adapterId;
  const [starting, setStarting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleUpdate = useCallback(() => {
    setActionError(null);
    setStarting(true);
    updateProviderCli(id)
      .then(applyProviderCliUpdateStarted)
      .catch((err: unknown) => {
        console.warn('[settings] cli update failed to start', err);
        setActionError(err instanceof Error ? err.message : 'Could not start the update');
      })
      .finally(() => setStarting(false));
  }, [id]);

  const run = status.update;
  const running = starting || run?.state === 'running';
  const name = MV_ADAPTERS[id]?.label ?? id;

  const version = (size: string) => (
    <Text testID={`settings-${id}-cli-version`} numberOfLines={1} className={`${size} text-mv-text-3`}>
      {status.installedVersion ?? 'Unknown version'}
    </Text>
  );

  return (
    <View testID={`settings-${id}-cli`} className="px-4 py-3">
      <View className="min-h-5 flex-row items-center gap-3">
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-mv-16 text-mv-text">
            {name}
          </Text>
          {status.updateAvailable ? version('text-mv-13') : null}
        </View>
        {!status.updateAvailable ? (
          version('text-mv-15')
        ) : status.canUpdate ? (
          <Btn kind="primary" small testID={`settings-${id}-cli-update`} disabled={running} onPress={handleUpdate}>
            {running ? (
              <View className="flex-row items-center gap-2">
                <Spin color={MV_LIGHT.onAccent} size={13} testID={`settings-${id}-cli-update-spin`} />
                <Text className="text-mv-15 font-semibold text-mv-on-accent">Updating…</Text>
              </View>
            ) : (
              `Update to ${status.latestVersion}`
            )}
          </Btn>
        ) : (
          <Text className="text-mv-15 text-mv-text-3">{`${status.latestVersion} is out`}</Text>
        )}
      </View>

      {status.updateAvailable && !status.canUpdate ? (
        <ManualCommand id={id} lead={MANUAL_UNKNOWN_LEAD} command={status.updateCommand} />
      ) : null}

      {actionError ? (
        <Text accessibilityRole="alert" testID={`settings-${id}-cli-error`} className="mt-2 text-mv-13 text-mv-red">
          {actionError}
        </Text>
      ) : null}

      {running && run ? <OutputBox id={id} output={run.output} /> : null}

      {run?.state === 'succeeded' ? (
        <View testID={`settings-${id}-cli-update-result`} className="mt-2">
          <Text className="text-mv-13 text-mv-green">
            {`Updated to ${run.versionAfter ?? status.latestVersion ?? status.installedVersion ?? 'the latest version'}`}
          </Text>
          <Text className="mt-0.5 text-mv-13 text-mv-text-3">{UPDATE_SUCCEEDED_NOTE}</Text>
        </View>
      ) : null}

      {run?.state === 'failed' ? (
        <View testID={`settings-${id}-cli-update-result`} className="mt-2">
          <Text className="text-mv-13 text-mv-red">{run.error ?? 'The update failed.'}</Text>
          <OutputBox id={id} output={run.output} />
          {run.permissionDenied ? (
            <ManualCommand id={id} lead={MANUAL_PERMISSION_LEAD} command={status.updateCommand} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
