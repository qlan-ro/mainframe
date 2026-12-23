import { useEffect, useState } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { memberName, useOffersStore } from './offers';
import { offerSource } from './person-transfer';

export interface ChatOffer {
  offer: CloudHandoffOffer;
  /** The member it was offered to. */
  to: string;
  recipient?: CloudMember;
  account: Account;
}

/** The latest offer this person made of the chat. The worker is only asked once the project has one. */
export function useChatOffer(chatId: string | undefined, localId: string | undefined): ChatOffer | undefined {
  const work = useSharedWork(localId);
  const account = work?.account;
  const project = work?.project;
  const entry = useOffersStore((s) => (project && s.account === account ? s.projects[project.id] : undefined));
  const own = entry?.offers.filter((offer) => offer.ownerId === project?.membershipId) ?? [];
  const asks = own.length > 0;
  const [source, setSource] = useState<{ chatId: string; id: string }>();
  useEffect(() => {
    if (!chatId || !asks) return;
    let current = true;
    offerSource(chatId).then(
      (id) => current && setSource({ chatId, id }),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [chatId, asks]);
  const offer = source && source.chatId === chatId ? own.find((o) => o.sourceId === source.id) : undefined;
  if (!offer || !account) return undefined;
  const recipient = entry?.members.find((member) => member.membershipId === offer.recipientId);
  return { offer, to: memberName(entry?.members, offer.recipientId), recipient, account };
}
