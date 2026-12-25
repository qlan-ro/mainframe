import { sessionsBenchEnabled, sessionsProbe } from '../gallery/sessions-probe';
import { View, TouchableOpacity, Pressable, type AccessibilityActionEvent } from 'react-native';
import { Text } from './ui/text';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRef } from 'react';
import { Archive, Timer } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';
import { togglePin } from '../lib/archive-session';
import { Divider } from './ui/group';
import { Spin } from './ui/spin';

/** Presentational session view model — no store types, so the gallery can render fixtures. */
export interface SessionRowVM {
  id: string;
  title: string;
  pinned?: boolean;
  answerable?: boolean;
  project?: string;
  adapter: string;
  model?: string;
  time: string;
  working?: boolean;
  attention?: boolean;
  reason?: string;
  failed?: boolean;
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
  onAnswer?: () => void;
  testID?: string;
}

const ARCHIVE_ACTION_WIDTH = 76;
const INDENT = 22;

export function SessionRow({ session, last, onPress, onLongPress, onArchive, onAnswer, testID }: SessionRowProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const swipeableRef = useRef<SwipeableMethods>(null);
  const id = testID ?? `session-row-${session.id}`;

  const statusText = [
    session.attention
      ? (session.reason ?? 'Needs you')
      : session.failed
        ? 'Failed'
        : session.working
          ? 'Working'
          : null,
    session.project ?? 'No project',
  ]
    .filter(Boolean)
    .join(' · ');
  const depth = session.depth ?? 0;
  const archiveLabel = session.temporary ? 'Discard session' : 'Archive session';
  // A screen reader can neither swipe the row nor hold it down, so both ways in are named actions.
  const runAction = ({ nativeEvent }: AccessibilityActionEvent) =>
    nativeEvent.actionName === 'answer'
      ? onAnswer?.()
      : nativeEvent.actionName === 'archive'
        ? onArchive(() => {})
        : onLongPress(0);

  const renderRightActions = () => (
    <View className="flex-row">
      {!session.temporary && (
        <Pressable
          accessibilityRole="button"
          className="w-16 items-center justify-center bg-mv-window-bg"
          onPress={() => {
            swipeableRef.current?.close();
            togglePin(session.id);
          }}
        >
          <Text style={{ color: t.accentInk }}>{session.pinned ? 'Unpin' : 'Pin'}</Text>
        </Pressable>
      )}
      <Pressable
        testID={`${id}-archive`}
        onPress={() => onArchive(() => swipeableRef.current?.close())}
        style={{
          width: ARCHIVE_ACTION_WIDTH,
          backgroundColor: t.chipBg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
        accessibilityRole="button"
        accessibilityLabel={archiveLabel}
      >
        <Archive color={t.text2} size={20} />
        <Text style={{ fontSize: 12, color: t.text2 }}>{session.temporary ? 'Discard' : 'Archive'}</Text>
      </Pressable>
    </View>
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
            ...(session.answerable && onAnswer ? [{ name: 'answer', label: 'Answer' }] : []),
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
                  color: session.attention
                    ? t.amber
                    : session.failed
                      ? colorScheme === 'dark'
                        ? '#e48aa3'
                        : '#b04466'
                      : t.text3,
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
            {session.answerable && onAnswer ? (
              <Pressable accessibilityRole="button" className="min-h-11 justify-center px-2" onPress={onAnswer}>
                <Text style={{ fontSize: 14, color: t.accentInk }}>Answer</Text>
              </Pressable>
            ) : (
              <Text style={{ fontSize: 14, color: t.text3 }}>{session.time}</Text>
            )}
            {session.temporary ? <Timer size={15} color={t.text3} accessibilityLabel="Temporary session" /> : null}
          </View>
        </TouchableOpacity>
      </ReanimatedSwipeable>
      {!last ? <Divider inset={14 + depth * INDENT} /> : null}
    </View>
  );
}
