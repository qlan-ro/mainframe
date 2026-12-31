/**
 * What stands between a session's messages and its agent never sees: what its person asked project bots, and the runs of
 * an assistant's automations that found nothing new.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import { useAwayFromTail } from '../runtime/use-away-from-tail';
import { useMessageId, useThreadMessages } from '../view-model/message-data';
import { useIsNestedTranscript } from './nested-transcript-context';
import { useTurnSelector } from './turn/turn-context';
import { placeAt, placeOf, type ExchangePlace } from './bot-exchange-places';

export interface BotExchangeEntry {
  id: string;
  /** The last message there was when the question went out; none when it opened the session. */
  messageId?: string;
  /** For what nobody asked: when it happened, in epoch milliseconds. It takes the place of `messageId`. */
  at?: number;
  node: ReactNode;
}

interface Source {
  /** Oldest first. */
  exchanges: readonly BotExchangeEntry[];
  /** After everything: what waits for the person, and what couldn't be loaded. */
  tail?: ReactNode;
}

type Placed = ReadonlyMap<ExchangePlace, BotExchangeEntry[]>;

const EMPTY: Source = { exchanges: [] };
const SourceContext = createContext<Source>(EMPTY);
const PlacedContext = createContext<Placed>(new Map());

export const BotExchangesProvider = SourceContext.Provider;

function usePlaced(exchanges: readonly BotExchangeEntry[]): Placed {
  const messages = useThreadMessages();
  const slices = useTurnSelector(({ model }) => model.slices, undefined);
  const older = useChatExtrasSelector((extras) => extras?.state.historyWindow?.hasMore === true);
  const loading = useChatExtrasSelector((extras) => extras?.state.loadState?.type === 'loading');
  const away = useAwayFromTail();
  const failed = new Set(messages.filter((m) => messageMeta(m)?.errorText).map(({ id }) => id));
  const endsTurn = (id: string) => slices?.get(id)?.footer === true && !failed.has(id);
  const loaded = { messages, endsTurn, older: older || (loading && !messages.length), away };
  // A string, so a streamed chunk that moves nothing leaves every row's context value alone.
  const places = exchanges
    .map(({ messageId, at }) => (at === undefined ? placeOf(messageId, loaded) : placeAt(at, loaded)))
    .join('\n');
  return useMemo(() => {
    const placed = new Map<ExchangePlace, BotExchangeEntry[]>();
    const each = places.split('\n') as ExchangePlace[];
    exchanges.forEach((entry, i) => placed.set(each[i]!, [...(placed.get(each[i]!) ?? []), entry]));
    return placed;
  }, [exchanges, places]);
}

function Entries({ entries }: { entries?: BotExchangeEntry[] }) {
  if (!entries) return null;
  return (
    <div className="flex min-w-0 flex-col gap-5 py-3">
      {entries.map(({ id, node }) => (
        <div key={id} className="min-w-0">
          {node}
        </div>
      ))}
    </div>
  );
}

/** Puts the exchanges around the message list; those inside it come from `BotExchangesAfter`. */
export function BotExchangeSlots({ children }: { children: ReactNode }) {
  const nested = useIsNestedTranscript();
  const given = useContext(SourceContext);
  const { exchanges, tail } = nested ? EMPTY : given;
  const placed = usePlaced(exchanges);
  return (
    <PlacedContext.Provider value={placed}>
      <Entries entries={placed.get('head')} />
      {children}
      <Entries entries={placed.get('tail')} />
      {tail}
    </PlacedContext.Provider>
  );
}

/** The exchanges that follow the message this row is mounted for. */
export function BotExchangesAfter() {
  const nested = useIsNestedTranscript();
  const placed = useContext(PlacedContext);
  const id = useMessageId();
  return nested ? null : <Entries entries={placed.get(`@${id}`)} />;
}
