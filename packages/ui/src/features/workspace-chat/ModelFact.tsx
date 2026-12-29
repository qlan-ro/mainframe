import { FadeLabel } from '@/components/ui/fade-label';
import { shortModelName } from '@/lib/model-name';
import { useAdapters } from '@/store/adapters';

/** The model's short name; its exact one shows when pointed at. */
export function ModelFact({ id, adapterId }: { id: string; adapterId?: string }) {
  const models = useAdapters().find((adapter) => adapter.id === adapterId)?.models ?? [];
  return <FadeLabel tooltip={id}>{shortModelName(id, models)}</FadeLabel>;
}

const PROVIDERS: Record<string, string> = { claude: 'Claude', codex: 'Codex' };

export function useProviderName(adapterId: string | undefined): string | undefined {
  const name = useAdapters().find((adapter) => adapter.id === adapterId)?.name;
  return name ?? (adapterId && (PROVIDERS[adapterId] ?? adapterId));
}
