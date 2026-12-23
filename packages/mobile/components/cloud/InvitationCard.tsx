import type { ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useInvitation } from '../../hooks/useInvitation';
import { useCloudAccount, type Account } from '../../lib/cloud/account';
import { setInvitationLink, type InvitationProblem } from '../../lib/cloud/invitation';
import { useServersStore } from '../../store/servers';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

export function leaveInvitation() {
  setInvitationLink(null);
  const started = useCloudAccount.getState().account || useServersStore.getState().servers.length > 0;
  router.dismissTo(started ? '/(tabs)/projects' : '/welcome');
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
  const { invitation, busy, problem, declined, decline, reload, dismiss } = useInvitation(account, link);
  if (declined)
    return (
      <Notice title="Invitation declined">
        <Btn kind="primary" testID="invitation-done" onPress={leaveInvitation}>
          Go to Projects
        </Btn>
      </Notice>
    );
  if (!invitation) {
    if (!problem) return <Notice title="Opening the invitation…" />;
    return <Unopened problem={problem} onRetry={reload} onDismiss={dismiss} />;
  }
  return (
    <Notice title={`${invitation.inviterName} invited you to ${invitation.projectName}`}>
      <Text testID="invitation-details" className="text-mv-15 text-mv-text-2">
        You’re signed in as {account.profile.name}. This link works once and expires on {day(invitation.expiresAt)}.
      </Text>
      <Text testID="invitation-join-elsewhere" className="text-mv-15 text-mv-text">
        To join, open the same link in Mainframe on your computer. You can’t join from this phone, because the key that
        protects shared sessions stays on that computer.
      </Text>
      {problem && (
        <Text accessibilityRole="alert" className="text-mv-15 text-mv-red">
          {problem.message}
        </Text>
      )}
      <Btn disabled={busy} testID="invitation-decline" onPress={() => void decline()}>
        {busy ? 'Declining…' : 'Decline'}
      </Btn>
    </Notice>
  );
}
