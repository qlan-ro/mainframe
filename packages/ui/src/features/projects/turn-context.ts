import type { TurnContext } from '@qlan-ro/mainframe-types';

/** The sender's private memory, knowledge and project instructions for the next turn of `chatId`, if it takes any. */
export function getTurnContext(_chatId: string): TurnContext | undefined {
  return undefined;
}
