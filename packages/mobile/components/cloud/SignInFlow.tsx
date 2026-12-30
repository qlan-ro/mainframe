import { Linking, View } from 'react-native';
import { cancelCloudSignIn, startCloudSignIn, useCloudSignIn } from '../../lib/cloud/sign-in';
import { copyText } from '../../lib/copy';
import { showToast } from '../../store/toast';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { MV_MONO } from '../../theme/tokens';

const STATUS = {
  idle: '',
  starting: 'Requesting a code…',
  waiting: 'Paste this code on the sign-in page. It is copied when you open the page.',
};

/** The code, its page and the way out of a sign-in that is under way. */
export function SignInFlow() {
  const { status, code, url, error } = useCloudSignIn();
  if (status === 'idle') return null;
  const failed = status === 'failed';
  const open = async () => {
    await copyText(code, null);
    await Linking.openURL(url).catch(() => showToast('Couldn’t open the sign-in page'));
  };
  return (
    <View testID="cloud-sign-in" className="gap-3 px-4 py-3">
      <Text
        accessibilityRole={failed ? 'alert' : undefined}
        className={`text-mv-15 ${failed ? 'text-mv-red' : 'text-mv-text-2'}`}
      >
        {failed ? error : STATUS[status]}
      </Text>
      {code ? (
        <Text
          selectable
          testID="cloud-sign-in-code"
          className="text-mv-20 text-mv-text"
          style={{ fontFamily: MV_MONO }}
        >
          {code}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <Btn small flex testID="cloud-sign-in-cancel" onPress={cancelCloudSignIn}>
          Cancel
        </Btn>
        {failed ? (
          <Btn small flex kind="primary" testID="cloud-sign-in-retry" onPress={() => void startCloudSignIn()}>
            Try again
          </Btn>
        ) : (
          <Btn small flex kind="primary" disabled={!url} testID="cloud-sign-in-open" onPress={() => void open()}>
            Open sign-in page
          </Btn>
        )}
      </View>
    </View>
  );
}
