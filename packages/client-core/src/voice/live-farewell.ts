import { CLOSE_WAIT_MS } from './limits';
import { closeEvent } from './live-wire';
import type { LiveConnection, VoiceClock } from './ports';

/** Ends one Live connection: silent at once, closed once the provider confirms or takes too long. */
export class LiveFarewell {
  private over = false;
  private finish = () => {};

  constructor(private readonly clock: VoiceClock) {}

  /** The provider closed the session, or the channel is gone: there is nothing left to wait for. */
  confirmed(): void {
    this.over = true;
    this.finish();
  }

  async close(connection: LiveConnection): Promise<void> {
    connection.setMicrophone(false);
    connection.stopPlayback();
    try {
      connection.send(closeEvent());
    } catch {
      // A channel that cannot send cannot confirm either, and the connection must still close.
      this.over = true;
    }
    if (!this.over) await this.wait();
    connection.close();
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => {
      const cancel = this.clock.schedule(resolve, CLOSE_WAIT_MS);
      this.finish = () => {
        cancel();
        resolve();
      };
    });
  }
}
