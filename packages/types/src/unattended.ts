export interface OfferedAnswer {
  label: string;
  description?: string;
}

/** A question an Unattended chat went on from without the person's answer. */
export interface DecidedAlone {
  id: string;
  question: string;
  /** The recommended answers it went on with. Empty when the agent decided itself. */
  answers: string[];
  options: OfferedAnswer[];
  multiSelect?: boolean;
  /** Epoch ms. */
  at: number;
}

export interface UnattendedQuestions {
  /** What was decided since the person last wrote to the chat. */
  decidedAlone?: DecidedAlone[];
  /** When each open question goes on without an answer (epoch ms), by request id. Derived, never persisted. */
  questionClocks?: Record<string, number>;
}
