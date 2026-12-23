import { View } from 'react-native';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { Text } from '../ui/text';

export interface SessionsEmptyProps {
  loading?: boolean;
  /** The list couldn't be read, so nothing is known about what it holds. */
  failed?: boolean;
  /** A filter or a search hides whatever there is. */
  filtered?: boolean;
  canCreate: boolean;
  /** Whether the phone has a worker to list sessions from. */
  paired: boolean;
  onRetry: () => void;
  onClearFilters?: () => void;
  testID: string;
}

function copy({ failed, filtered, canCreate, paired }: SessionsEmptyProps) {
  if (!paired) return { title: 'No worker paired', hint: 'Pair one in Settings to see its sessions.' };
  if (failed) return { title: 'Couldn’t load sessions', hint: 'Check that the worker is running.' };
  if (filtered) return { title: 'No sessions match these filters.' };
  return {
    title: 'No sessions yet',
    hint: canCreate ? 'Tap + to start one.' : 'Add a project in Mainframe on your computer to get started.',
  };
}

/** In place of the list while it has no rows, for whichever reason. */
export function SessionsEmpty(props: SessionsEmptyProps) {
  const { loading, filtered, onRetry, onClearFilters, testID } = props;
  const failed = props.paired && props.failed;
  if (loading) {
    return (
      <View
        testID={`${testID}-loading`}
        accessible
        accessibilityLabel="Loading sessions"
        className="items-center justify-center"
        style={{ paddingTop: 96 }}
      >
        <Spin size={22} testID={`${testID}-loading-spinner`} />
      </View>
    );
  }
  const { title, hint } = copy(props);
  return (
    <View testID={`${testID}-empty`} className="items-center justify-center px-8" style={{ paddingTop: 96, gap: 6 }}>
      <Text
        accessibilityRole={failed ? 'alert' : undefined}
        className="text-center text-mv-16 font-semibold text-mv-text"
      >
        {title}
      </Text>
      {hint ? <Text className="text-center text-mv-14 text-mv-text-3">{hint}</Text> : null}
      {failed ? (
        <Btn small kind="tinted" testID={`${testID}-retry`} onPress={onRetry}>
          Try again
        </Btn>
      ) : filtered && onClearFilters ? (
        <Btn small kind="tinted" testID={`${testID}-clear-filters`} onPress={onClearFilters}>
          Clear filters
        </Btn>
      ) : null}
    </View>
  );
}
