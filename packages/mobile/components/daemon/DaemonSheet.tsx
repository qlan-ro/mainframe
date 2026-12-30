import { useRowDetails } from '../ui/use-row-details';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { Check, Lock, MoreHorizontal, Pencil, Plus, Server, Trash2 } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { useServersStore, type Server as ServerEntry } from '../../store/servers';
import { switchServer } from '../../lib/switch-server';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Menu } from '../ui/menu';
import { Btn } from '../ui/btn';
import { Divider } from '../ui/group';
import { ServerChip, ConnDot, type ConnStatus } from '../ui/chips';
import { STATUS_COPY, statusTone, useServerStatus } from './status';

interface DaemonRowProps {
  server: Pick<ServerEntry, 'id' | 'host' | 'label'>;
  active: boolean;
  status: ConnStatus;
  last: boolean;
  onPress: () => void;
  onManage: (pageY: number) => void;
  testID: string;
}

function StatusLine({ status, host, lines }: { status: ConnStatus; host: string; lines: number | undefined }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="mt-0.5 gap-1.5">
      <View className="flex-row items-center gap-1.5">
        <ConnDot status={status} size={7} />
        <Text style={{ color: statusTone(t, status) }} className="text-[13px] font-semibold">
          {STATUS_COPY[status]}
        </Text>
      </View>
      <Text numberOfLines={lines} className="font-mono text-mv-12 text-mv-text-3">
        {host}
      </Text>
    </View>
  );
}

export function DaemonRow({ server, active, status, last, onPress, onManage, testID }: DaemonRowProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const { details, lines } = useRowDetails(`${server.label}, ${STATUS_COPY[status]}, ${server.host}`);
  const dim = status === 'unreachable' || status === 'disconnected';

  return (
    <>
      {/* Side by side: a screen reader can't reach a button inside another one. */}
      <View className="flex-row items-center pr-2.5">
        <Pressable
          testID={testID}
          accessibilityRole="button"
          {...details}
          accessibilityState={{ ...details.accessibilityState, selected: active }}
          onPress={onPress}
          className="min-w-0 flex-1 flex-row items-center gap-2.5 px-2.5 py-2.5"
        >
          <View style={{ width: 18 }} className="items-center justify-center">
            {active ? <Check size={18} color={t.accent} strokeWidth={2.6} /> : null}
          </View>
          <ServerChip d={server} size={38} dim={dim} testID={`${testID}-chip`} />
          <View style={{ opacity: dim ? 0.72 : 1 }} className="min-w-0 flex-1">
            <Text
              numberOfLines={lines}
              style={{ letterSpacing: -0.2 }}
              className="text-[16px] font-semibold text-mv-text"
            >
              {server.label}
            </Text>
            <StatusLine lines={lines} status={status} host={server.host} />
          </View>
        </Pressable>
        <Pressable
          testID={`${testID}-manage`}
          accessibilityRole="button"
          accessibilityLabel={`Manage ${server.label}`}
          onPress={(e) => onManage(e.nativeEvent.pageY)}
          hitSlop={7}
          style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: t.chipBg }}
          className="items-center justify-center"
        >
          <MoreHorizontal size={17} color={t.text2} />
        </Pressable>
      </View>
      {!last ? <Divider inset={66} /> : null}
    </>
  );
}

interface DaemonSheetProps {
  visible: boolean;
  onClose: () => void;
  onAddServer: () => void;
  onRename?: (id: string) => void;
  onRepair?: (id: string) => void;
  onRemove?: (id: string) => void;
  testID?: string;
}

type MenuRow = { id: string; pageY: number };
type AddProps = { testID: string; onAddServer: () => void };

function WorkerMenu({
  menuRow,
  close,
  testID,
  onRename,
  onRepair,
  onRemove,
}: Pick<DaemonSheetProps, 'onRename' | 'onRepair' | 'onRemove'> & {
  menuRow: MenuRow | null;
  close: () => void;
  testID: string;
}) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const menuId = menuRow?.id ?? null;

  return (
    <Menu
      testID={`${testID}-menu`}
      overlay
      visible={menuId !== null}
      anchorPageY={menuRow?.pageY ?? 0}
      onClose={close}
      rows={[
        {
          label: 'Rename',
          icon: <Pencil size={18} color={t.text3} />,
          onPress: () => menuId && onRename?.(menuId),
        },
        {
          label: 'Pair again',
          icon: <Lock size={18} color={t.text3} />,
          onPress: () => menuId && onRepair?.(menuId),
        },
        { label: '', sep: true },
        {
          label: 'Remove',
          danger: true,
          icon: <Trash2 size={18} color={t.red} />,
          onPress: () => menuId && onRemove?.(menuId),
        },
      ]}
    />
  );
}

function FirstWorker({ testID, onAddServer }: AddProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View testID={`${testID}-empty`} className="items-center px-8 py-10">
      <View
        style={{ width: 62, height: 62, borderRadius: 17, backgroundColor: hexAlpha(t.accent, 0.1) }}
        className="mb-4 items-center justify-center"
      >
        <Server size={26} color={t.accent} />
      </View>
      <Text style={{ letterSpacing: -0.3 }} className="text-[19px] font-bold text-mv-text">
        No workers yet
      </Text>
      <Text className="mt-1.5 max-w-[268px] text-center text-[14px] leading-5 text-mv-text-3">
        Add a Mainframe worker you control and its agents show up here. Nothing runs on this phone.
      </Text>
      <View className="mt-[22px] w-full">
        <Btn testID={`${testID}-pair-first`} kind="primary" onPress={onAddServer}>
          Add your first worker
        </Btn>
      </View>
    </View>
  );
}

function AddWorker({ testID, onAddServer }: AddProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={`${testID}-add`}
      accessibilityRole="button"
      onPress={onAddServer}
      className="mt-3.5 flex-row items-center gap-2.5 rounded-r11 border-hairline border-mv-border bg-mv-content px-3.5 py-3"
    >
      <View
        style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: hexAlpha(t.accent, 0.1) }}
        className="items-center justify-center"
      >
        <Plus size={19} color={t.accent} />
      </View>
      <Text className="text-[16px] font-semibold text-mv-accent">Add worker…</Text>
    </Pressable>
  );
}

export function DaemonSheet({ visible, onClose, onAddServer, testID = 'daemon-sheet', ...actions }: DaemonSheetProps) {
  const servers = useServersStore((s) => s.servers);
  const activeId = useServersStore((s) => s.activeId);
  const statusOf = useServerStatus();
  const [menuRow, setMenuRow] = useState<MenuRow | null>(null);
  const handleSelect = (id: string) => {
    if (id !== activeId || statusOf(id) === 'disconnected') switchServer(id).catch(() => {});
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      scroll
      testID={testID}
      header={
        <>
          <SheetTitle title="Workers" onClose={onClose} testID={`${testID}-title`} />
          <Text className="-mt-1.5 px-5 pb-3 text-[13px] text-mv-text-3">
            Sessions shows the worker you pick. Projects lists them all.
          </Text>
        </>
      }
      overlay={<WorkerMenu {...actions} testID={testID} menuRow={menuRow} close={() => setMenuRow(null)} />}
    >
      {servers.length === 0 ? (
        <FirstWorker testID={testID} onAddServer={onAddServer} />
      ) : (
        <View testID={`${testID}-list`} className="px-4">
          <View className="overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
            {servers.map((s, i) => (
              <DaemonRow
                key={s.id}
                server={s}
                active={s.id === activeId}
                status={statusOf(s.id)}
                last={i === servers.length - 1}
                onPress={() => handleSelect(s.id)}
                onManage={(pageY) => setMenuRow({ id: s.id, pageY })}
                testID={`${testID}-row-${s.id}`}
              />
            ))}
          </View>
          <AddWorker testID={testID} onAddServer={onAddServer} />
        </View>
      )}
    </Sheet>
  );
}
