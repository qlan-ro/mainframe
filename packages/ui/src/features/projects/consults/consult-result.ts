/** What a bot has answered so far, and what to say about it when that isn't simply the answer. */
export interface ConsultResult {
  /** The question, when only the bot's worker keeps it. */
  question?: string;
  answer: string;
  status?: string;
  tone?: 'fail' | 'warning';
  /** Nothing more will come: no need to keep listening. */
  settled: boolean;
}
