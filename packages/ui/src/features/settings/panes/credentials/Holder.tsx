import { Name } from '@/features/credentials/Name';
import type { GrantHolder } from './grantees';

export function Holder({ holder }: { holder: GrantHolder }) {
  return <Name text={holder.name} quoted={holder.chat} />;
}
