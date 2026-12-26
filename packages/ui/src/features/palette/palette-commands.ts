import { shortcutAction } from '@/features/shortcuts/action-store';
import { openFile } from '@/features/files/workspace-file-actions';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useCheatSheetStore } from '@/features/shortcuts/cheat-sheet-store';
import { chordHint } from '@/features/shortcuts/chord-hint';
import {
  hasScrollTraceOwner,
  saveScrollTrace,
  setTraceEnabled,
  traceEnabled,
} from '@/features/chat/thread/scroll-owner-trace';
import { mfToast } from '@/lib/toast';

export interface PaletteCommand {
  id: string;
  label: string;
  /** Keyboard hint glyphs (e.g. "⌘⇧R"); rendered as kbd chips. */
  hint?: string;
  /** Listed only for a search of at least `HIDDEN_MIN_TERM` characters that matches it, never in the full list. */
  hidden?: boolean;
  run: () => void;
}

const HIDDEN_MIN_TERM = 6;

/** The opt-in scroll diagnostic for the plain transcript list (`scroll-owner-trace.ts`). */
function scrollDiagnosticsCommand(): PaletteCommand {
  const on = traceEnabled();
  return {
    id: 'scroll-diagnostics',
    label: on ? 'Turn off scroll diagnostics' : 'Turn on scroll diagnostics',
    hidden: true,
    run: () => {
      setTraceEnabled(!on);
      mfToast.success(on ? 'Scroll diagnostics off' : 'Scroll diagnostics on', {
        description: on ? undefined : 'Save from ⌘K, then type >scroll. Traces are written to the app log.',
      });
    },
  };
}

export function getPaletteCommands(projectId?: string, vendorSessionId?: string): PaletteCommand[] {
  return [
    {
      id: 'new-session',
      label: 'New session',
      hint: chordHint('sessions.new') ?? undefined,
      run: () => shortcutAction('sessions.new')?.(0),
    },
    {
      id: 'new-terminal',
      label: 'New terminal',
      hint: chordHint('workspace.new-terminal') ?? undefined,
      run: () => emitSurfaceIntent({ type: 'new-terminal' }),
    },
    { id: 'home', label: 'Home', hint: chordHint('app.home') ?? undefined, run: () => shortcutAction('app.home')?.(0) },
    {
      id: 'tasks',
      label: 'Tasks',
      hint: chordHint('app.tasks') ?? undefined,
      run: () => shortcutAction('app.tasks')?.(0),
    },
    ...(vendorSessionId ? [copySessionId(vendorSessionId)] : []),
    {
      id: 'review',
      label: 'Review changes…',
      hint: chordHint('app.review') ?? undefined,
      run: () => emitSurfaceIntent({ type: 'open-review' }),
    },
    {
      id: 'settings',
      label: 'Settings…',
      hint: chordHint('app.settings') ?? undefined,
      run: () => emitSurfaceIntent({ type: 'open-settings' }),
    },
    {
      id: 'sidebar',
      label: 'Toggle sidebar',
      hint: chordHint('sessions.toggle-sidebar') ?? undefined,
      run: () => emitSurfaceIntent({ type: 'toggle-sidebar' }),
    },
    ...(projectId ? [openFile] : []),
    { id: 'files', label: 'Toggle files', run: () => emitSurfaceIntent({ type: 'toggle-workspace-files' }) },
    {
      id: 'workspace',
      label: 'Reveal Workspace surface',
      run: () => emitSurfaceIntent({ type: 'activate-surface', surface: 'workspace' }),
    },
    {
      id: 'keyboard-shortcuts',
      label: 'Keyboard shortcuts',
      hint: chordHint('app.cheat-sheet') ?? undefined,
      // Opens directly rather than through `toggleCheatSheet()`: the palette is
      // itself a Dialog, so the toggle's "another modal is open" guard would
      // stand down against the palette's own still-mounted content.
      run: () => useCheatSheetStore.getState().setOpen(true),
    },
    scrollDiagnosticsCommand(),
    {
      id: 'save-scroll-trace',
      label: 'Save scroll trace',
      hidden: true,
      run: () => {
        if (saveScrollTrace()) mfToast.success('Scroll trace saved');
        else
          mfToast.info('No active scroll trace', {
            description: hasScrollTraceOwner()
              ? 'To turn on diagnostics, open ⌘K, then type >scroll.'
              : 'Open a chat transcript to record a scroll trace.',
          });
      },
    },
  ];
}

export function filterCommands(cmds: PaletteCommand[], term: string): PaletteCommand[] {
  const t = term.trim().toLowerCase();
  return cmds.filter((c) =>
    c.hidden ? t.length >= HIDDEN_MIN_TERM && c.label.toLowerCase().includes(t) : c.label.toLowerCase().includes(t),
  );
}

function copySessionId(vendorSessionId: string): PaletteCommand {
  return {
    id: 'copy-session-id',
    label: 'Copy Session ID',
    run: async () => {
      try {
        await navigator.clipboard.writeText(vendorSessionId);
        mfToast.success('Session ID copied');
      } catch {
        mfToast.error('Couldn’t copy the session ID');
      }
    },
  };
}
