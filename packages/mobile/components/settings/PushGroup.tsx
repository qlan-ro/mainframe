import { View } from 'react-native';
import { PUSH_CHOICES, usePushSettings } from '../../hooks/usePushSettings';
import { useServersStore, type Server } from '../../store/servers';
import { useServerStatus } from '../daemon/status';
import { Btn } from '../ui/btn';
import type { ConnStatus } from '../ui/chips';
import { Group, GroupRow } from '../ui/group';
import { Text } from '../ui/text';

function Problem({ testID, message, onRetry }: { testID: string; message: string; onRetry?: () => void }) {
  return (
    <View testID={testID} className="flex-row items-center gap-3 px-4 py-[11px]">
      <Text accessibilityRole="alert" className="min-w-0 flex-1 text-mv-15 text-mv-red">
        {message}
      </Text>
      {onRetry ? (
        <Btn small testID={`${testID}-retry`} onPress={onRetry}>
          Retry
        </Btn>
      ) : null}
    </View>
  );
}

function WorkerPushGroup({ server, status }: { server: Server; status: ConnStatus }) {
  const connected = status === 'connected';
  const offline = !connected && status !== 'connecting';
  const { values, saving, loadFailed, saveFailed, load, save } = usePushSettings(connected);
  return (
    <Group
      testID="settings-push-group"
      header="Push to phone"
      footer={`Applies to every phone paired with ${server.label}. When Claude asks for your attention, the computer shows a notification too.`}
    >
      {values
        ? PUSH_CHOICES.map((choice, i) => (
            <GroupRow
              key={choice.id}
              testID={`settings-push-${choice.id}`}
              label={choice.label}
              toggle
              toggleValue={values[choice.id]}
              toggleDisabled={!connected || choice.id in saving}
              onToggleChange={(on) => void save(choice, on)}
              last={i === PUSH_CHOICES.length - 1 && !offline && !loadFailed && !saveFailed}
            />
          ))
        : null}
      {!values && !offline && !loadFailed ? <GroupRow testID="settings-push-loading" label="Loading…" last /> : null}
      {offline ? (
        <Problem testID="settings-push-offline" message={`Connect to ${server.label} to change these.`} />
      ) : loadFailed ? (
        <Problem testID="settings-push-failed" message="Couldn’t load these settings." onRetry={() => void load()} />
      ) : saveFailed ? (
        <Problem testID="settings-push-save-failed" message={`Couldn’t save “${saveFailed}”. Try again.`} />
      ) : null}
    </Group>
  );
}

/** Settings → Push to phone: what the active worker sends to its paired phones. */
export function PushGroup() {
  const server = useServersStore((s) => s.servers.find(({ id }) => id === s.activeId));
  const statusOf = useServerStatus();
  if (!server) return null;
  return <WorkerPushGroup key={server.id} server={server} status={statusOf(server.id)} />;
}
