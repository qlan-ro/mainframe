import type { ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useInvitation } from '../../hooks/useInvitation';
import type { Account } from '../../lib/cloud/account';
import { setInvitationLink, type InvitationProblem } from '../../lib/cloud/invitation';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

export function leaveInvitation() {
  setInvitationLink(null);
  router.dismissTo('/(tabs)/projects');
}

function Notice({ title, children, alert }: { title: string; children?: ReactNode; alert?: boolean }) {
  return (
    <View className="gap-4 px-5">
      <Text accessibilityRole={alert ? 'alert' : 'header'} className="text-mv-20 font-semibold text-mv-text">
        {title}
      </Text>
      {children}
    </View>
  );
}

const Done = () => (
  <Btn kind="primary" testID="invitation-done" onPress={leaveInvitation}>
    Go to Projects
  </Btn>
);

type UnopenedProps = { problem: InvitationProblem; onRetry: () => void; onDismiss: () => void };

function Unopened({ problem, onRetry, onDismiss }: UnopenedProps) {
  return (
    <Notice alert title={problem.message}>
      {problem.retry && (
        <Btn kind="primary" testID="invitation-retry" onPress={onRetry}>
          Try again
        </Btn>
      )}
      <Btn testID="invitation-another" onPress={onDismiss}>
        Use another link
      </Btn>
    </Notice>
  );
}

export function InvitationCard({ account, link }: { account: Account; link: string }) {
  const { invitation, busy, problem, done, answer, reload, dismiss } = useInvitation(account, link);
  if (done === 'joined')
    return (
      <Notice title={`You joined ${invitation?.projectName}`}>
        <Done />
      </Notice>
    );
  if (done === 'declined')
    return (
      <Notice title="Invitation declined">
        <Done />
      </Notice>
    );
  if (!invitation) {
    if (!problem) return <Notice title="Opening the invitation…" />;
    return <Unopened problem={problem} onRetry={reload} onDismiss={dismiss} />;
  }
  return (
    <Notice title={`${invitation.inviterName} invited you to ${invitation.projectName}`}>
      <Text testID="invitation-details" className="text-mv-15 text-mv-text-2">
        You’ll join as {account.profile.name}. This link works once and expires on {day(invitation.expiresAt)}.
      </Text>
      {problem && (
        <Text accessibilityRole="alert" className="text-mv-15 text-mv-red">
          {problem.message}
        </Text>
      )}
      <View className="flex-row gap-2">
        <Btn flex disabled={Boolean(busy)} testID="invitation-decline" onPress={() => void answer('decline')}>
          {busy === 'decline' ? 'Declining…' : 'Decline'}
        </Btn>
        <Btn
          flex
          kind="primary"
          disabled={Boolean(busy)}
          testID="invitation-accept"
          onPress={() => void answer('accept')}
        >
          {busy === 'accept' ? 'Joining…' : 'Join project'}
        </Btn>
      </View>
    </Notice>
  );
}
