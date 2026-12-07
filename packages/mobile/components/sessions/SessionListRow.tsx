import { memo } from 'react';
import { View } from 'react-native';
import { shallow } from 'zustand/shallow';
import { SessionRow, type SessionRowVM } from '../SessionRow';
import { Divider } from '../ui/group';
import { Text } from '../ui/text';
import { TaskDisclosureRow } from './TaskDisclosureRow';

interface Props {
  session: SessionRowVM;
  header?: string;
  last: boolean;
  expanded: boolean;
  groupTestID: string;
  onPress: (id: string) => void;
  onLongPress: (id: string, pageY: number, temporary?: boolean) => void;
  onArchive: (id: string, close: () => void) => void;
  onToggle: (id: string) => void;
}

export const SessionListRow = memo(
  function SessionListRow({
    session,
    header,
    last,
    expanded,
    groupTestID,
    onPress,
    onLongPress,
    onArchive,
    onToggle,
  }: Props) {
    const hasTasks = (session.taskCount ?? 0) > 0;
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
            last={last || hasTasks}
            onPress={() => onPress(session.id)}
            onLongPress={(pageY) => onLongPress(session.id, pageY, session.temporary)}
            onArchive={(close) => onArchive(session.id, close)}
          />
          {hasTasks ? (
            <TaskDisclosureRow
              parentId={session.id}
              count={session.taskCount ?? 0}
              running={session.taskRunning ?? 0}
              expanded={expanded}
              depth={session.depth ?? 0}
              onToggle={() => onToggle(session.id)}
            />
          ) : null}
          {hasTasks && !last ? <Divider inset={66 + (session.depth ?? 0) * 22} /> : null}
        </View>
      </View>
    );
  },
  ({ session: before, ...previous }, { session: after, ...next }) => shallow(previous, next) && shallow(before, after),
);
