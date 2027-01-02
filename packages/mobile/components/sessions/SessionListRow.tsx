import { memo } from 'react';
import { View } from 'react-native';
import { shallow } from 'zustand/shallow';
import type { FirstTap } from '../../hooks/useFirstTap';
import { SessionRow, type SessionRowVM } from '../SessionRow';
import { Text } from '../ui/text';

interface Props {
  session: SessionRowVM;
  header?: string;
  last: boolean;
  groupTestID: string;
  onPress: (id: string) => void;
  onLongPress: (id: string) => void;
  onAnswer?: (id: string) => void;
  onArchive: (id: string, close: () => void) => void;
  firstTap: FirstTap;
}

export const SessionListRow = memo(
  function SessionListRow({
    session,
    header,
    last,
    groupTestID,
    onPress,
    onLongPress,
    onAnswer,
    onArchive,
    firstTap,
  }: Props) {
    const top = header ? 'rounded-t-xl border-t-hairline' : '';
    const bottom = last ? 'rounded-b-xl border-b-hairline' : '';

    return (
      <View className={last ? 'mx-4 mb-[22px]' : 'mx-4'}>
        {header ? (
          <Text
            testID={`${groupTestID}-header`}
            className="px-4 pb-[7px] text-mv-13 font-medium text-mv-text-3"
            style={{ letterSpacing: 0.03 * 13 }}
          >
            {header}
          </Text>
        ) : null}
        <View className={`overflow-hidden border-x-hairline border-mv-border bg-mv-content ${top} ${bottom}`}>
          <SessionRow
            session={session}
            last={last}
            onPress={() => onPress(session.id)}
            onLongPress={() => onLongPress(session.id)}
            onAnswer={() => onAnswer?.(session.id)}
            onArchive={(close) => onArchive(session.id, close)}
            firstTap={firstTap}
          />
        </View>
      </View>
    );
  },
  ({ session: { unsent: was, ...before }, ...previous }, { session: { unsent, ...after }, ...next }) =>
    shallow(previous, next) && shallow(before, after) && shallow(was, unsent),
);
