import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import type { ViewInstance } from 'react-native';
import { Text } from '../../components/ui/text';
import { Lock, Pencil, Trash2 } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../../components/ui/sheet';
import { Menu } from '../../components/ui/menu';
import { DaemonRow } from '../../components/daemon/DaemonSheet';
import { MV_DAEMONS_SEED, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

function PinnedMenu({ anchorPageY }: { anchorPageY: number }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Menu
      testID="gallery-daemon-menu-menu"
      overlay
      visible
      anchorPageY={anchorPageY}
      onClose={() => {}}
      rows={[
        { label: 'Rename', icon: <Pencil size={18} color={t.text3} />, onPress: () => {} },
        { label: 'Pair again', icon: <Lock size={18} color={t.text3} />, onPress: () => {} },
        { label: '', sep: true },
        { label: 'Remove', danger: true, icon: <Trash2 size={18} color={t.red} />, onPress: () => {} },
      ]}
    />
  );
}

export default function GalleryDaemonMenu() {
  useForceColorScheme('light');
  useSeedServers();
  const pinnedRef = useRef<ViewInstance>(null);
  const [anchorPageY, setAnchorPageY] = useState(0);
  const measurePinned = useCallback(() => {
    pinnedRef.current?.measureInWindow((_x, y) => setAnchorPageY(y));
  }, []);

  if (!__DEV__) return null;

  const pinnedId = MV_DAEMONS_SEED[MV_DAEMONS_SEED.length - 1].id;

  return (
    <View testID="gallery-daemon-menu" className="flex-1 bg-mv-window-bg">
      <Sheet visible onClose={() => {}} testID="gallery-daemon-menu-sheet">
        <SheetTitle title="Workers" onClose={() => {}} testID="gallery-daemon-menu-sheet-title" />
        <Text className="-mt-1.5 px-5 pb-3 text-[13px] text-mv-text-3">
          Sessions shows the worker you pick. Projects lists them all.
        </Text>
        <View className="px-4">
          <View className="overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
            {MV_DAEMONS_SEED.map((d, i) => {
              return (
                <View
                  key={d.id}
                  ref={d.id === pinnedId ? pinnedRef : undefined}
                  onLayout={d.id === pinnedId ? measurePinned : undefined}
                >
                  <DaemonRow
                    server={d}
                    status={d.status}
                    active={d.id === 'studio'}
                    last={i === MV_DAEMONS_SEED.length - 1}
                    onPress={() => {}}
                    onManage={() => {}}
                    testID={`gallery-daemon-menu-${d.id}`}
                  />
                </View>
              );
            })}
          </View>
        </View>

        <PinnedMenu anchorPageY={anchorPageY} />
      </Sheet>
    </View>
  );
}
