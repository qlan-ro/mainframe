/**
 * use-context-breakdown — what fills the context window (Claude Code's
 * `/context`), fetched from the daemon when the context card opens.
 *
 * The daemon keeps the breakdown the adapter reported after the last turn, with
 * the totals it was measured at. One fetch per chat and turn: the cache is keyed
 * by the totals the composer shows, which change every turn, so reopening the
 * card in the same turn reuses the answer (including "none", for Codex), and
 * nothing polls. A breakdown measured at other totals than the ones on screen
 * is never shown, so the list always adds up to the header.
 */
import { useEffect, useState } from 'react';
import type { ContextBreakdown } from '@qlan-ro/mainframe-types';
import { getContextBreakdown } from '@/lib/api/context';

type Totals = { totalTokens: number; maxTokens: number };

/** The latest turn's answer per chat; an older turn's answer is replaced, never kept. */
const answers = new Map<string, { key: string; breakdown: ContextBreakdown | null }>();
const pending = new Map<string, Promise<void>>();

const answered = (chatId: string, key: string) => answers.get(chatId)?.key === key;

const turnKey = (chatId: string, totals: Totals) => `${chatId}\u0000${totals.totalTokens}\u0000${totals.maxTokens}`;

const matches = (breakdown: ContextBreakdown | null, totals: Totals): breakdown is ContextBreakdown =>
  breakdown != null && breakdown.totalTokens === totals.totalTokens && breakdown.maxTokens === totals.maxTokens;

function fetchOnce(port: number, chatId: string, key: string): Promise<void> {
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const request = getContextBreakdown(port, chatId)
    .then((breakdown) => {
      answers.set(chatId, { key, breakdown });
    })
    .catch((err: unknown) => console.warn('[context-breakdown] fetch failed', err))
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

/** Forget every cached answer (tests). */
export function resetContextBreakdownCache(): void {
  answers.clear();
  pending.clear();
}

export function useContextBreakdown(
  open: boolean,
  port: number | null,
  chatId: string | undefined,
  totals: Totals | null | undefined,
): ContextBreakdown | null {
  const key = chatId && totals ? turnKey(chatId, totals) : null;
  const [, setSettled] = useState<string | null>(null);

  useEffect(() => {
    if (!open || port == null || key == null || chatId == null || answered(chatId, key)) return;
    let live = true;
    void fetchOnce(port, chatId, key).then(() => {
      if (live) setSettled(key);
    });
    return () => {
      live = false;
    };
  }, [open, key, port, chatId]);

  if (key == null || chatId == null || totals == null || !answered(chatId, key)) return null;
  const answer = answers.get(chatId)!.breakdown;
  return matches(answer, totals) ? answer : null;
}
