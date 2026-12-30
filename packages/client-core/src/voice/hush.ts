/** Why the device, and not the person, keeps the voice quiet for now. */
export type VoicePause = 'call' | 'headset' | 'background' | 'reading';

/** Whether answers stay unspoken. A pause passes; the person's own "stop talking" lasts until they ask for something. */
export class Hush {
  private cutOff = false;
  private readonly pauses = new Set<VoicePause>();

  get on(): boolean {
    return this.cutOff || this.pauses.size > 0;
  }

  cut(): void {
    this.cutOff = true;
  }

  pause(reason: VoicePause): void {
    this.pauses.add(reason);
  }

  /** Lifts one pause, or all of them. */
  unpause(reason?: VoicePause): void {
    if (reason) this.pauses.delete(reason);
    else this.pauses.clear();
  }

  end(): void {
    this.cutOff = false;
    this.pauses.clear();
  }
}
