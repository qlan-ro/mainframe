import { FadingName } from './ui/fading-name';
import { sessionsBenchEnabled, sessionsProbe } from '../gallery/sessions-probe';
import { View, TouchableOpacity, Pressable, type AccessibilityActionEvent } from 'react-native';
import { Text } from './ui/text';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRef } from 'react';
import { Archive, Pin, PinOff, Timer } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, type MVTheme } from '../theme/tokens';
import { togglePin } from '../lib/archive-session';
import type { FirstTap } from '../hooks/useFirstTap';
import { Btn } from './ui/btn';
import { Divider } from './ui/group';
import { Spin } from './ui/spin';

/** Presentational session view model — no store types, so the gallery can render fixtures. */
export interface SessionRowVM {
  id: string;
  title: string;
  pinned?: boolean;
  answerable?: boolean;
  /** Its project, or what a bot is. Empty when the title says it all. */
  project?: string;
  time: string;
  working?: boolean;
  attention?: boolean;
  reason?: string;
  failed?: boolean;
  /** Why it failed, in one plain line. */
  failureReason?: string;
  /** What a session at its usage limit says instead of its state. */
  limit?: string;
  /** The servers its agent left running. */
  stillRuns?: string;
  temporary?: boolean;
  /** A message of the person's that didn't go out. */
  unsent?: { word: string; text: string };
  unread?: boolean;
  /** Nesting level under a parent chat (forks); 0 = top level. */
  depth?: 0 | 1 | 2;
}

interface SessionRowProps {
  session: SessionRowVM;
  last?: boolean;
  onPress: () => void;
  onLongPress: () => void;
  onArchive: (close: () => void) => void;
  onAnswer?: () => void;
  /** The list's: the next row moves up when one is archived. */
  firstTap: FirstTap;
  testID?: string;
}

/** The one word a session's state comes down to. */
export function rowState(session: SessionRowVM, t: MVTheme): { word: string; color: string } | undefined {
  if (session.unsent) return { word: session.unsent.word, color: t.fail };
  if (session.attention) return { word: session.reason ?? 'Needs you', color: t.amber };
  if (session.limit) return { word: session.limit, color: t.text3 };
  if (session.failed) return { word: 'Failed', color: t.fail };
  return session.working ? { word: 'Working', color: t.text3 } : undefined;
}

const ACTION_WIDTH = 76;
const INDENT = 22;

export function SessionRow({
  session,
  last,
  onPress,
  onLongPress,
  onArchive,
  onAnswer,
  firstTap,
  testID,
}: SessionRowProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const swipeableRef = useRef<SwipeableMethods>(null);
  const id = testID ?? `session-row-${session.id}`;

  const state = rowState(session, t);
  const why = session.failed && state?.word === 'Failed' ? session.failureReason : undefined;
  const detail = session.unsent
    ? session.unsent.text
    : [
        why,
        session.project ?? 'No project',
        session.stillRuns && !session.working && !session.attention ? `Still runs ${session.stillRuns}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
  const depth = session.depth ?? 0;
  const PinIcon = session.pinned ? PinOff : Pin;
  const archiveLabel = session.temporary ? 'Discard session' : 'Archive session';
  // A screen reader can neither swipe the row nor hold it down, so both ways in are named actions.
  const runAction = ({ nativeEvent }: AccessibilityActionEvent) =>
    nativeEvent.actionName === 'answer'
      ? onAnswer?.()
      : nativeEvent.actionName === 'archive'
        ? onArchive(() => {})
        : onLongPress();

  const renderRightActions = () => (
    <View className="flex-row">
      {!session.temporary && (
        <Pressable
          accessibilityRole="button"
          className="items-center justify-center bg-mv-window-bg"
          style={{ width: ACTION_WIDTH }}
          onPress={() => {
            swipeableRef.current?.close();
            togglePin(session.id);
          }}
        >
          <PinIcon color={t.text2} size={20} />
          <Text style={{ fontSize: 12, color: t.text2 }}>{session.pinned ? 'Unpin' : 'Pin'}</Text>
        </Pressable>
      )}
      <Pressable
        testID={`${id}-archive`}
        onPress={firstTap(() => onArchive(() => swipeableRef.current?.close()))}
        style={{
          width: ACTION_WIDTH,
          backgroundColor: t.text2,
          alignItems: 'center',
          justifyContent: 'center',
        }}
        accessibilityRole="button"
        accessibilityLabel={archiveLabel}
      >
        <Archive color={t.content} size={20} />
        <Text style={{ fontSize: 12, color: t.content }}>{session.temporary ? 'Discard' : 'Archive'}</Text>
      </Pressable>
    </View>
  );

  return (
    <View onLayout={sessionsBenchEnabled && session.id === 'inventory-0' ? () => sessionsProbe.layout?.() : undefined}>
      <ReanimatedSwipeable
        ref={swipeableRef}
        renderRightActions={renderRightActions}
        rightThreshold={ACTION_WIDTH / 2}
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
          onPress={firstTap(onPress)}
          onLongPress={onLongPress}
          activeOpacity={0.7}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <FadingName
              className="font-semibold text-mv-text"
              style={{ fontSize: 16, lineHeight: 21, letterSpacing: -0.2 }}
            >
              {session.title}
            </FadingName>
            {(state || detail) && (
              <View className="flex-row items-center" style={{ gap: 6, marginTop: 3 }}>
                {session.attention && !session.unsent ? (
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.amber }} />
                ) : session.working && !session.unsent ? (
                  <Spin size={11} color={t.live} />
                ) : null}
                <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: t.text3, flexShrink: 1 }}>
                  {state ? (
                    <Text style={{ color: state.color, fontWeight: state.color === t.text3 ? '400' : '600' }}>
                      {state.word}
                    </Text>
                  ) : null}
                  {state && detail ? (why ? '  ' : ' · ') : ''}
                  {detail}
                </Text>
              </View>
            )}
          </View>
          {session.unread ? (
            <View
              accessibilityLabel="Unread"
              style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.accent }}
            />
          ) : null}
          <View className="flex-row items-center" style={{ gap: 6 }}>
            {session.answerable && onAnswer ? (
              <Btn small kind="tinted" onPress={onAnswer}>
                Answer
              </Btn>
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
