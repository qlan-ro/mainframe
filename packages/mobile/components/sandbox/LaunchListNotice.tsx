import { View } from 'react-native';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';

interface LaunchListNoticeProps {
  state: 'loading' | 'ready' | 'failed';
  onRetry: () => void;
}

const COPY = {
  loading: 'Loading launch configs…',
  ready: 'Nothing to launch. This project has no package.json scripts, compose file or launch.json.',
  failed: 'Couldn’t load the launch configs.',
};

/** In place of the pages while there is no config to show, for whichever reason. */
export function LaunchListNotice({ state, onRetry }: LaunchListNoticeProps) {
  return (
    <View testID={`sandbox-${state}`} className="flex-1 items-center gap-4 px-8" style={{ paddingVertical: 40 }}>
      <Text
        accessibilityRole={state === 'failed' ? 'alert' : undefined}
        className="text-center text-mv-17 text-mv-text-2"
      >
        {COPY[state]}
      </Text>
      {state === 'failed' ? (
        <Btn small kind="tinted" testID="sandbox-retry" onPress={onRetry}>
          Try again
        </Btn>
      ) : null}
    </View>
  );
}
