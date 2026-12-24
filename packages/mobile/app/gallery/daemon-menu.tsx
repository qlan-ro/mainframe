import { useCallback, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { ViewInstance } from 'react-native';
import { Text } from '../../components/ui/text';
import { Check, Lock, MoreHorizontal, Pencil, Trash2 } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../../components/ui/sheet';
import { Menu } from '../../components/ui/menu';
import { Divider } from '../../components/ui/group';
import { ServerChip, ConnDot, type ConnStatus } from '../../components/ui/chips';
import { MV_DAEMONS_SEED, MV_DAEMON_STATUS, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/**
 * `DaemonSheet` keeps its per-row manage-menu state internal (no prop to force it
 * open from outside), so this page rebuilds the same row layout with the sheet's
 * exported pieces to pin the menu open on the needs-repair ("Old laptop") row.
 */
export default function GalleryDaemonMenu() {
  useForceColorScheme('light');
  useSeedServers();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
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
          Agents and code run on the server you pick — one connected at a time.
        </Text>
        <View className="px-4">
          <View className="overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
            {MV_DAEMONS_SEED.map((d, i) => {
              const status = d.status as ConnStatus;
              const dim = status === 'unreachable';
              const toneColor = status === 'connected' ? t.green : status === 'unreachable' ? t.red : t.amber;
              return (
                <View
                  key={d.id}
                  ref={d.id === pinnedId ? pinnedRef : undefined}
                  onLayout={d.id === pinnedId ? measurePinned : undefined}
                >
                  <Pressable className="flex-row items-center gap-2.5 px-2.5 py-2.5">
                    <View style={{ width: 18 }} className="items-center justify-center">
                      {d.id === 'studio' ? <Check size={18} color={t.accent} strokeWidth={2.6} /> : null}
                    </View>
                    <ServerChip d={d} size={38} dim={dim} testID={`gallery-daemon-menu-chip-${d.id}`} />
                    <View style={{ opacity: dim ? 0.72 : 1 }} className="min-w-0 flex-1">
                      <Text
                        numberOfLines={1}
                        style={{ letterSpacing: -0.2 }}
                        className="text-[16px] font-semibold text-mv-text"
                      >
                        {d.label}
                      </Text>
                      <View className="mt-0.5 flex-row items-center gap-1.5">
                        <ConnDot status={status} size={7} />
                        <Text style={{ color: toneColor }} className="text-[13px] font-semibold">
                          {MV_DAEMON_STATUS[d.status].word}
                        </Text>
                        <Text className="text-[13px] text-mv-text-4">·</Text>
                        <Text numberOfLines={1} className="flex-1 font-mono text-[11.5px] text-mv-text-3">
                          {d.host}
                        </Text>
                      </View>
                    </View>
                    <View
                      testID={`gallery-daemon-menu-manage-${d.id}`}
                      style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: t.chipBg }}
                      className="items-center justify-center"
                    >
                      <MoreHorizontal size={17} color={t.text2} />
                    </View>
                  </Pressable>
                  {i < MV_DAEMONS_SEED.length - 1 ? <Divider inset={66} /> : null}
                </View>
              );
            })}
          </View>
        </View>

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
      </Sheet>
    </View>
  );
}
