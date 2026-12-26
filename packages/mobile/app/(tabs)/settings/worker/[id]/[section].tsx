import { Redirect, useLocalSearchParams } from 'expo-router';
import { WorkerSection } from '../../../../../components/settings/WorkerSection';
import { WORKER_SECTIONS, type WorkerSectionId } from '../../../../../components/settings/WorkerSummary';
import { useServersStore } from '../../../../../store/servers';

export default function WorkerSettingsSection() {
  const { id, section } = useLocalSearchParams<{ id: string; section: WorkerSectionId }>();
  const server = useServersStore((s) => (s.activeId === id ? s.servers.find((item) => item.id === id) : undefined));
  if (!server || !(section in WORKER_SECTIONS)) return <Redirect href="/(tabs)/settings" />;
  return <WorkerSection key={id} server={server} section={section} />;
}
