import { sessionsBenchEnabled, sessionsProbe } from '../gallery/sessions-probe';
import { View, TouchableOpacity, Pressable, type AccessibilityActionEvent } from 'react-native';
import { Text } from './ui/text';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRef } from 'react';
import { Archive, ChevronRight, Timer } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_ADAPTERS, MV_DARK, MV_LIGHT } from '../theme/tokens';
import { AdapterChip } from './ui/chips';
import { Divider } from './ui/group';
import { Spin } from './ui/spin';

/** Presentational session view model — no store types, so the gallery can render fixtures. */
export interface SessionRowVM {
  id: string;
  title: string;
  /** Set when the title alone doesn't tell the row from one in another project. */
  project?: string;
  adapter: string;
  model?: string;
  time: string;
  working?: boolean;
  attention?: boolean;
  temporary?: boolean;
  unread?: boolean;
  /** Nesting level under a parent chat (forks); 0 = top level. */
  depth?: 0 | 1 | 2;
}

interface SessionRowProps {
  session: SessionRowVM;
  last?: boolean;
  onPress: () => void;
  onLongPress: (pageY: number) => void;
  onArchive: (close: () => void) => void;
  testID?: string;
}

const ARCHIVE_ACTION_WIDTH = 76;
const INDENT = 22;

export function SessionRow({ session, last, onPress, onLongPress, onArchive, testID }: SessionRowProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const swipeableRef = useRef<SwipeableMethods>(null);
  const id = testID ?? `session-row-${session.id}`;

  const meta = MV_ADAPTERS[session.adapter];
  const adapterKey = meta ? session.adapter : 'claude';
  const baseLabel = session.attention ? 'Needs you' : session.working ? 'Working' : (meta?.label ?? session.adapter);
  const statusText = [baseLabel, session.project ?? session.model].filter(Boolean).join(' · ');
  const depth = session.depth ?? 0;
  const chipSize = depth > 0 ? 32 : 40;

  const archiveLabel = session.temporary ? 'Discard session' : 'Archive session';
  // A screen reader can neither swipe the row nor hold it down, so both ways in are named actions.
  const runAction = ({ nativeEvent }: AccessibilityActionEvent) =>
    nativeEvent.actionName === 'archive' ? onArchive(() => {}) : onLongPress(0);

  const renderRightActions = () => (
    <Pressable
      testID={`${id}-archive`}
      onPress={() => onArchive(() => swipeableRef.current?.close())}
      style={{ width: ARCHIVE_ACTION_WIDTH, backgroundColor: t.red, alignItems: 'center', justifyContent: 'center' }}
      accessibilityRole="button"
      accessibilityLabel={archiveLabel}
    >
      <Archive color={MV_LIGHT.onAccent} size={22} />
    </Pressable>
  );

  return (
    <View onLayout={sessionsBenchEnabled && session.id === 'inventory-0' ? () => sessionsProbe.layout?.() : undefined}>
      <ReanimatedSwipeable
        ref={swipeableRef}
        renderRightActions={renderRightActions}
        rightThreshold={ARCHIVE_ACTION_WIDTH / 2}
        friction={2}
        overshootRight={false}
      >
        <TouchableOpacity
          testID={id}
          accessibilityRole="button"
          accessibilityActions={[
            { name: 'archive', label: archiveLabel },
            { name: 'more', label: 'More actions' },
          ]}
          onAccessibilityAction={runAction}
          className="flex-row items-center bg-mv-content"
          style={{ paddingVertical: 11, paddingHorizontal: 14, paddingLeft: 14 + depth * INDENT, gap: 12 }}
          onPress={onPress}
          onLongPress={(e) => onLongPress(e.nativeEvent.pageY)}
          activeOpacity={0.7}
        >
          <AdapterChip adapter={adapterKey} size={chipSize} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              className="font-semibold text-mv-text"
              style={{ fontSize: 16, lineHeight: 21, letterSpacing: -0.2 }}
            >
              {session.title}
            </Text>
            <View className="flex-row items-center" style={{ gap: 6, marginTop: 3 }}>
              {session.attention ? (
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.amber }} />
              ) : session.working ? (
                <Spin size={11} color={t.live} />
              ) : null}
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 13,
                  lineHeight: 18,
                  color: session.attention ? t.amber : t.text3,
                  fontWeight: session.attention ? '600' : '400',
                  flexShrink: 1,
                }}
              >
                {statusText}
              </Text>
            </View>
          </View>
          {session.unread ? (
            <View
              accessibilityLabel="Unread"
              style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.accent }}
            />
          ) : null}
          <View className="flex-row items-center" style={{ gap: 6 }}>
            <Text style={{ fontSize: 14, color: t.text3 }}>{session.time}</Text>
            {session.temporary ? <Timer size={15} color={t.text3} accessibilityLabel="Temporary session" /> : null}
            <ChevronRight size={15} color={t.text4} />
          </View>
        </TouchableOpacity>
      </ReanimatedSwipeable>
      {!last ? <Divider inset={66 + depth * INDENT} /> : null}
    </View>
  );
}
