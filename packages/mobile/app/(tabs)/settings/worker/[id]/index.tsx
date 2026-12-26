import { Redirect, useLocalSearchParams } from 'expo-router';
import { useWorkerProjects } from '../../../../../hooks/useWorkers';
import { WorkerPage } from '../../../../../components/settings/WorkerPage';

export default function WorkerSettings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { workers, refresh } = useWorkerProjects();
  const worker = workers.find(({ server }) => server.id === id);
  if (!worker) return <Redirect href={workers.length ? '/(tabs)/settings' : '/welcome'} />;
  return <WorkerPage key={id} worker={worker} retry={refresh} />;
}
