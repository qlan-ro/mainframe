import type { SendResult, TargetEvent, VoiceTarget } from '@qlan-ro/mainframe-client-core/voice/ports';

type Listener = (event: TargetEvent) => void;

interface NewSessionHost {
  /** Creates the session, or finds the one an earlier try made, and gives access to its chat. */
  open(): Promise<VoiceTarget>;
  /** The session has its first message. Called once. */
  begun(): void;
}

/** A session that does not exist yet: the first message creates it, so voice that says nothing leaves none behind. */
export class NewSessionTarget implements VoiceTarget {
  private opening: Promise<VoiceTarget> | null = null;
  private chat: VoiceTarget | null = null;
  private begun = false;
  private sending = 0;
  /** A message may have arrived, so its next try must go to the same chat. */
  private unsure = false;
  private readonly listeners = new Map<Listener, () => void>();

  constructor(
    private readonly draftId: string,
    private readonly host: NewSessionHost,
  ) {}

  /** The chat's own from the first message on: unsent words before that belong to the draft. */
  get id(): string {
    return this.begun && this.chat ? this.chat.id : this.draftId;
  }

  /** Whether the session has a message, or one on its way. */
  get inUse(): boolean {
    return this.begun || this.sending > 0;
  }

  async send(text: string, key: string): Promise<SendResult> {
    return this.during(async (opened) => {
      const chat = await opened.catch(() => null);
      if (!chat) return { kind: 'returned' };
      const result = await chat.send(text, key);
      this.unsure ||= result.kind === 'uncertain';
      if (result.kind === 'sent') this.begin();
      return result;
    });
  }

  /** Runs a first message that goes the ordinary way, once voice follows the session it goes to. */
  async around<T>(send: (chatId: string) => Promise<T>): Promise<T> {
    return this.during(async (opened) => {
      const { id } = await opened;
      const sent = await send(id);
      this.begin();
      return sent;
    });
  }

  expectReply(text: string, key: string): void {
    this.chat?.expectReply?.(text, key);
  }

  follow(listener: Listener): () => void {
    this.listeners.set(listener, this.chat?.follow(listener) ?? (() => {}));
    return () => {
      this.listeners.get(listener)?.();
      this.listeners.delete(listener);
    };
  }

  async stop(): Promise<void> {
    await this.chat?.stop();
  }

  private async during<T>(work: (opened: Promise<VoiceTarget>) => Promise<T>): Promise<T> {
    this.sending++;
    try {
      return await work((this.opening ??= this.open()));
    } finally {
      this.sending--;
      if (!this.inUse && !this.unsure) this.release();
    }
  }

  private async open(): Promise<VoiceTarget> {
    const chat = await this.host.open();
    this.chat = chat;
    for (const listener of this.listeners.keys()) this.listeners.set(listener, chat.follow(listener));
    return chat;
  }

  private begin(): void {
    if (this.begun) return;
    this.begun = true;
    this.host.begun();
  }

  /** Nothing went in: the person may choose another model before the next try. */
  private release(): void {
    this.listeners.forEach((unfollow, listener) => {
      unfollow();
      this.listeners.set(listener, () => {});
      listener({ type: 'activity', running: false, steps: 0 });
      listener({ type: 'attention', waiting: false });
    });
    this.opening = null;
    this.chat = null;
  }
}
