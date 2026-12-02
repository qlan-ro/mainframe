/**
 * Verifies, once per window, that the isolated renderer enforces a preview's
 * isolation before any agent HTML mounts (todo #437). The probe document is
 * the host's own (`src-tauri/src/html_preview/probe_document.rs`): this side
 * sends only the health-check URL it tries to reach. It runs in the renderer
 * itself (`html_preview_probe`) under the preview's policy and records
 * whether a request, an image, a nested frame, storage, cookies, another
 * window, a popup, the app's IPC or app globals were within reach, then tries
 * to navigate itself.
 *
 * The host judges that record (`src-tauri/src/html_preview/verdict.rs`): it
 * needs a complete record with every field of the right type, adds what its
 * own handlers saw, and refuses to open any page until a probe has passed.
 * This side only reads the verdict. Anything but a well-formed pass keeps
 * previews off, and the row names the checks that failed.
 */
import { htmlPreviewProbe } from '@/lib/tauri/html-preview';

export type Isolation =
  | { readonly verified: true }
  | { readonly verified: false; readonly failures: readonly string[]; readonly reason: string };

const NO_VERDICT = 'the isolation check gave no verdict';

function failed(failures: string[]): Isolation {
  return { verified: false, failures, reason: failures.join('; ') };
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/** Reads the host's verdict. A pass must say so with no failures; a refusal must name what failed. */
export function readVerdict(value: unknown): Isolation {
  if (typeof value !== 'object' || value === null) return failed([NO_VERDICT]);
  const { verified, failures } = value as { verified?: unknown; failures?: unknown };
  if (!isStrings(failures)) return failed([NO_VERDICT]);
  if (verified === true && failures.length === 0) return { verified: true };
  if (verified === false && failures.length > 0) return failed(failures);
  return failed([NO_VERDICT]);
}

/** Runs one probe in the isolated renderer. `target` is a harmless URL it tries to reach (the daemon's health check). */
export async function runProbe(target: string): Promise<Isolation> {
  try {
    return readVerdict(await htmlPreviewProbe(target));
  } catch {
    return failed(['the isolation check could not run']);
  }
}

let verified: Promise<Isolation> | undefined;

/** The window's verdict. A pass is kept for the window's life; a failure is tried again next time. */
export function verifyIsolation(target: string): Promise<Isolation> {
  if (verified) return verified;
  const attempt = runProbe(target);
  verified = attempt;
  void attempt.then((result) => {
    if (!result.verified && verified === attempt) verified = undefined;
  });
  return attempt;
}

/** Drops a kept pass, so the next preview probes again: the host refused to open a page after all. */
export function forgetIsolation(): void {
  verified = undefined;
}
