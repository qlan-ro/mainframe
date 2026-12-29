/**
 * How a chat with a bot looks: questions and answers only, with its steps one click away. Off by default, so sessions
 * and the phone keep the full transcript.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { create } from 'zustand';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { goToAnswers } from './steps-focus';
import { WaitingCardProvider } from './waiting-card';
import './bot-look.css';

export interface BotLook {
  chatId: string;
  name: string;
  /** `steps`: the full session view, opened from an answer. */
  view: 'answers' | 'steps';
  /** What waits on the person in a chat whose requests don't come from the session. */
  request?: ReactNode;
}

const Look = createContext<BotLook | null>(null);

interface StepsViews {
  /** Chats that show their steps, each with the turn they were opened from. */
  chats: ReadonlyMap<string, string | undefined>;
  open: (chatId: string, turnKey?: string) => void;
  close: (chatId: string) => void;
}

export const useStepsViews = create<StepsViews>((set) => ({
  chats: new Map(),
  open: (chatId, turnKey) => set(({ chats }) => ({ chats: new Map(chats).set(chatId, turnKey) })),
  close: (chatId) => set(({ chats }) => ({ chats: new Map([...chats].filter(([id]) => id !== chatId)) })),
}));

interface ProviderProps {
  chatId?: string | null;
  name?: string;
  request?: ReactNode;
  children: ReactNode;
}

export function BotLookProvider({ chatId, name, request, children }: ProviderProps) {
  const steps = useStepsViews((s) => chatId != null && s.chats.has(chatId));
  const value = useMemo<BotLook | null>(
    () => (chatId && name ? { chatId, name, view: steps ? 'steps' : 'answers', request } : null),
    [chatId, name, steps, request],
  );
  return (
    <Look.Provider value={value}>
      <WaitingCardProvider>{children}</WaitingCardProvider>
    </Look.Provider>
  );
}

export const useBotLook = () => useContext(Look);
export const useAnswersOnly = () => useContext(Look)?.view === 'answers';

/** Says that the steps show, and leads back to the answers. */
export function StepsBar() {
  const look = useBotLook();
  if (look?.view !== 'steps') return null;
  const { chatId } = look;
  function back(button: HTMLElement) {
    const { chats, close } = useStepsViews.getState();
    close(chatId);
    void goToAnswers(button, chats.get(chatId));
  }
  return (
    <div data-testid="bot-steps-bar" className="flex shrink-0 items-center px-2 pt-1.5">
      <Button
        variant="ghost"
        size="sm"
        data-testid="bot-steps-close"
        data-steps-back
        className="text-muted-foreground"
        onClick={(event) => back(event.currentTarget)}
      >
        <ArrowLeft data-icon="inline-start" />
        Back to the answers
      </Button>
    </div>
  );
}
