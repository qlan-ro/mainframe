import { useEffect, useState } from 'react';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { handOffDialogs, type HandOffDialogRequest } from './hand-off-request';
import { OfferSync } from './OfferSync';
import { TakenOverHost } from './TakenOverHost';

const HandOffDialog = loadOnOpen(
  () => import('./MoveDialog').then((m) => m.HandOffDialog),
  ({ close }) => close(),
);
const CheckDialog = loadOnOpen(
  () => import('./CheckDialog').then((m) => m.CheckDialog),
  ({ close }) => close(),
);
const TakeOverDialog = loadOnOpen(
  () => import('./TakeOverDialog').then((m) => m.TakeOverDialog),
  ({ close }) => close(),
);

export function MoveHost() {
  const [open, setOpen] = useState<HandOffDialogRequest>();
  useEffect(() => {
    const show = (e: Event) => e instanceof CustomEvent && setOpen(e.detail as HandOffDialogRequest);
    handOffDialogs.addEventListener('open', show);
    return () => handOffDialogs.removeEventListener('open', show);
  }, []);
  usePreload(HandOffDialog);
  usePreload(CheckDialog);
  usePreload(TakeOverDialog);
  const close = () => setOpen(undefined);
  return (
    <>
      <OfferSync />
      <TakenOverHost />
      {open?.kind === 'hand-off' && <HandOffDialog key={open.request.chatId} request={open.request} close={close} />}
      {open?.kind === 'check' && <CheckDialog key={open.request.sent.offer.id} request={open.request} close={close} />}
      {open?.kind === 'take-over' && <TakeOverDialog key={open.offer.id} offer={open.offer} close={close} />}
    </>
  );
}
