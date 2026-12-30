import { Fragment } from 'react';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { ASK_SIDE, askSideKeys } from './delivery-hint';
import { useCanAskSide } from './use-can-ask-side';

/** What the arrow's tooltip says: each way to send, with its keys. */
export function SendWays({ ways, side }: { ways: readonly { label: string; keys: string }[]; side: boolean }) {
  const canAskSide = useCanAskSide() && side;
  const rows = canAskSide ? [...ways, { label: ASK_SIDE, keys: askSideKeys(isMacPlatform()) }] : ways;
  return (
    <span className="grid grid-cols-[1fr_auto] gap-x-5 gap-y-1">
      {rows.map(({ label, keys }) => (
        <Fragment key={label}>
          <span>{label}</span>
          <span className="text-right opacity-75">{keys}</span>
        </Fragment>
      ))}
    </span>
  );
}
