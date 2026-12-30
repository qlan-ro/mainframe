/** What quitting would stop on this computer. */
export interface QuitWork {
  sessions: { title: string; project: string | null }[];
  /** The next automation due in the coming hours, `at` in Unix milliseconds. */
  automation: { name: string; at: number } | null;
}

/** Text selected in another app, for a new session. */
export interface SelectedText {
  text: string;
  /** The app it comes from. */
  from: string | null;
  /** It was longer than what is kept. */
  shortened: boolean;
}

export interface Arrivals {
  quit: QuitWork;
  text: SelectedText;
  /** The chat a pressed banner is about. */
  banner: { workerId: string; chatId: string };
}
