import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RunStepRow } from '../../components/automations/RunStepRow';
import { ConversationNotice, leave } from '../../components/conversations/ConversationNotice';
import { Btn } from '../../components/ui/btn';
import { NavBar } from '../../components/ui/nav-bar';
import { Text } from '../../components/ui/text';
import { isLive, useRun, type LoadedRun } from '../../hooks/useRun';
import { cancelAutomationRun, startAutomationRun } from '../../lib/api';
import { runMoment, runSteps } from '../../lib/run-steps';
import { useProjectsStore } from '../../store/projects';
import { showToast } from '../../store/toast';

function RunButton({ loaded: { run }, reload }: { loaded: LoadedRun; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const act = (work: () => Promise<void>, refusal: string) => {
    setBusy(true);
    void work()
      .catch(() => showToast(refusal))
      .finally(() => setBusy(false));
  };
  const stop = () => act(() => cancelAutomationRun(run.id).then(reload), 'Couldn’t stop the run');
  const start = () =>
    act(async () => {
      const { id } = await startAutomationRun(run.automationId);
      router.replace(`/run/${id}`);
    }, 'Couldn’t start the run');
  return isLive(run) ? (
    <Btn testID="run-stop" busy={busy} onPress={stop}>
      Stop
    </Btn>
  ) : (
    <Btn testID="run-now" kind="primary" busy={busy} onPress={start}>
      Run now
    </Btn>
  );
}

function Run({ loaded, reload }: { loaded: LoadedRun; reload: () => Promise<void> }) {
  const { run, timeline, automation, catalog } = loaded;
  const { bottom } = useSafeAreaInsets();
  const project = useProjectsStore((s) => s.projects.find(({ id }) => id === automation.projectId)?.name);
  const steps = runSteps(run, timeline, automation, catalog);
  const error = steps.some(({ text }) => text === run.error?.split('\n')[0]) ? null : run.error;
  return (
    <View className="flex-1 bg-mv-content">
      <NavBar back title={automation.name} testID="run-nav" onBackPress={leave} />
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: bottom + 18 }}>
        <Text testID="run-moment" className="pb-4 text-mv-15 text-mv-text-3">
          {[runMoment(run, Date.now()), project].filter(Boolean).join(', ')}
        </Text>
        {steps.map((step, i) => (
          <RunStepRow key={step.id} step={step} last={i === steps.length - 1} />
        ))}
        {error && (
          <Text testID="run-error" className="pb-5 text-mv-15 text-mv-red">
            {error}
          </Text>
        )}
        <RunButton loaded={loaded} reload={reload} />
      </ScrollView>
    </View>
  );
}

export default function RunScreen() {
  const { runId } = useLocalSearchParams<{ runId: string }>();
  const { loaded, failure, reload } = useRun(runId);
  if (loaded) return <Run key={runId} loaded={loaded} reload={reload} />;
  const notice = {
    gone: { message: 'This run is gone. Its automation was deleted.' },
    offline: { message: 'Couldn’t load this run.', onAction: () => void reload() },
    loading: { message: 'Loading the run…' },
  }[failure ?? 'loading'];
  return <ConversationNotice title="Automation run" {...notice} />;
}
