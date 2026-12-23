/** What the agent works from: memory files, the session's files and skills, and its attachments. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { SessionAttachment, SessionContext } from '@qlan-ro/mainframe-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  context: null as SessionContext | null,
  failed: false,
  retry: vi.fn(),
  openSheet: vi.fn(),
  intent: vi.fn(),
  attachment: vi.fn(),
}));
vi.mock('@/features/sessions/use-session-context', () => ({
  useSessionContext: () => ({
    context: state.context,
    chatId: 'chat-9',
    failed: state.failed,
    retry: state.retry,
  }),
}));
vi.mock('@/features/setup-advisor/use-setup-advisor', () => ({
  useSetupAdvisor: (select: (advisor: object) => unknown) => select({ openSheet: state.openSheet }),
}));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: state.intent }));
vi.mock('@/lib/api/attachments', () => ({ getAttachment: state.attachment }));

import { TooltipProvider } from '@/components/ui/tooltip';
import {
  AttachmentsSection,
  MemorySection,
  MentionsSection,
  SessionContextProvider,
  SkillsSection,
} from '../ContextSections';

/** Renders the sections; what it returns shows another context in them. */
function renderSections(context: Partial<SessionContext> | null) {
  const empty = { globalFiles: [], projectFiles: [], mentions: [], attachments: [], modifiedFiles: [], skillFiles: [] };
  const sections = (next: Partial<SessionContext> | null) => {
    state.context = next && { ...empty, ...next };
    return (
      <SessionContextProvider>
        <MemorySection />
        <MentionsSection />
        <SkillsSection />
        <AttachmentsSection port={31415} />
      </SessionContextProvider>
    );
  };
  const view = render(sections(context), { wrapper: TooltipProvider });
  return (next: Partial<SessionContext> | null) => view.rerender(sections(next));
}
const rowsOf = (section: string) =>
  [...screen.getByRole('region', { name: section }).querySelectorAll('button')].map((row) => row.textContent);
/** The path each click on a row of the section opens. */
function opened(section: string) {
  state.intent.mockClear();
  screen
    .getByRole('region', { name: section })
    .querySelectorAll('button')
    .forEach((row) => fireEvent.click(row));
  return state.intent.mock.calls.map(([intent]) => (intent.type === 'open-file' ? intent.path : intent));
}

beforeEach(() => {
  vi.clearAllMocks();
  state.failed = false;
  state.attachment.mockResolvedValue({ name: 'shot.png', mediaType: 'image/png', kind: 'image', data: 'QUJD' });
});

describe('context sections', () => {
  it('hides what is empty, but keeps Skills, the only way to the skills the project has', () => {
    renderSections({});
    expect(screen.getAllByRole('region').map((el) => el.getAttribute('aria-label'))).toEqual(['Skills']);
    expect(screen.getByTestId('session-panel-skills-empty')).toHaveTextContent('No skills used');
    fireEvent.click(screen.getByRole('button', { name: 'Manage' }));
    expect(state.openSheet).toHaveBeenCalledWith('skills');
  });

  it('says the skills are loading or could not be loaded, not that there are none', () => {
    const show = renderSections(null);
    expect(screen.getByRole('status')).toHaveTextContent('Loading skills…');
    expect(screen.queryByTestId('session-panel-skills-empty')).toBeNull();
    state.failed = true;
    show(null);
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load skills.');
    expect(screen.queryByTestId('session-panel-skills-empty')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(state.retry).toHaveBeenCalledOnce();
  });

  it('gives each attachment tile the focus and its whole file name', async () => {
    renderSections({
      attachments: [
        { id: 'a1', name: 'orders-2026-november-final.csv', mediaType: 'text/csv', sizeBytes: 1, kind: 'file' },
      ] as SessionAttachment[],
    });
    const tile = screen.getByRole('img', { name: 'orders-2026-november-final.csv' });
    expect(tile).toHaveTextContent('.csv');
    act(() => tile.focus());
    expect(tile).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('orders-2026-november-final.csv');
  });

  it('lists memory files, the global ones first, with an estimated size', () => {
    renderSections({
      globalFiles: [{ path: '/Users/dev/.claude/CLAUDE.md', content: 'x'.repeat(12_800), source: 'global' }],
      // Not a whole number of tokens: rounded up.
      projectFiles: [{ path: 'CLAUDE.md', content: 'abcde', source: 'project' }],
    });
    expect(screen.getByRole('heading', { name: 'Memory files' })).toBeInTheDocument();
    expect(rowsOf('Memory files')).toEqual(['CLAUDE.md~3.2Kglobal', 'CLAUDE.md~2project']);
    expect(opened('Memory files')).toEqual(['/Users/dev/.claude/CLAUDE.md', 'CLAUDE.md']);
  });

  it('lists the session’s files once, with why each is here, and its skills apart', () => {
    const mention = (path: string | undefined, kind: 'file' | 'agent', source: 'user' | 'auto' | 'attachment') =>
      ({ id: `${path}`, kind, source, name: 'x', path, timestamp: 't' }) as SessionContext['mentions'][number];
    renderSections({
      mentions: [
        mention('src/deep/app.ts', 'file', 'user'),
        mention('src/auto.ts', 'file', 'auto'),
        mention('src/agent.ts', 'agent', 'user'),
        mention('src/attached.ts', 'file', 'attachment'),
        mention(undefined, 'file', 'user'),
      ],
      modifiedFiles: ['src/deep/app.ts', 'src/edited.ts'],
      skillFiles: [
        { path: '/skills/review/SKILL.md', displayName: 'Review' },
        { path: '/skills/deploy/SKILL.md', displayName: 'Deploy' },
      ],
    });
    expect(rowsOf('Mentioned files')).toEqual(['app.tsmentioned', 'auto.tsauto', 'edited.tsedited']);
    expect(screen.getByRole('button', { name: 'src/deep/app.ts, mentioned' })).toBeInTheDocument();
    expect(opened('Mentioned files')).toEqual(['src/deep/app.ts', 'src/auto.ts', 'src/edited.ts']);

    expect(rowsOf('Skills')).toEqual(['Manage', 'Review', 'Deploy']);
    expect(screen.getByRole('button', { name: '/skills/review/SKILL.md' })).toHaveTextContent('Review');
    expect(opened('Skills')).toEqual(['/skills/review/SKILL.md', '/skills/deploy/SKILL.md']);
  });

  it('shows the first six files, then all of them, then six again', () => {
    const files = Array.from({ length: 8 }, (_, i) => `src/f${i}.ts`);
    const show = renderSections({ modifiedFiles: files.slice(0, 6) });
    expect(rowsOf('Mentioned files')).toHaveLength(6);
    show({ modifiedFiles: files });
    expect(rowsOf('Mentioned files').slice(5)).toEqual(['f5.tsedited', 'Show all 8']);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 8' }));
    expect(rowsOf('Mentioned files').slice(7)).toEqual(['f7.tsedited', 'Show fewer']);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(rowsOf('Mentioned files')).toHaveLength(7);
  });
});

describe('the session’s attachments', () => {
  const attachment = (id: string, kind: 'image' | 'file') =>
    ({ id, name: kind === 'image' ? `${id}.png` : `${id}.pdf`, kind }) as SessionAttachment;
  const many = (kind: 'image' | 'file', length: number) =>
    Array.from({ length }, (_, i) => attachment(`${kind}-${i}`, kind));
  const tiles = () => screen.getAllByTestId(/^session-panel-attachment-(image|file)/);

  it('are tiles: an image is loaded and opens the lightbox, a file only shows its kind', async () => {
    renderSections({ attachments: [attachment('image-1', 'image'), attachment('file-1', 'file')] });
    expect(tiles()).toHaveLength(2);
    expect(tiles()[1]).toHaveTextContent('.pdf');
    fireEvent.click(tiles()[1]!);
    expect(screen.queryByTestId('image-lightbox-dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open file-1.pdf' })).toBeNull();

    await screen.findByRole('img', { name: 'image-1.png' });
    expect(state.attachment).toHaveBeenCalledExactlyOnceWith(31415, 'chat-9', 'image-1');
    fireEvent.click(screen.getByRole('button', { name: 'Open image-1.png' }));
    expect(await screen.findByTestId('image-lightbox-dialog')).toBeInTheDocument();
  });

  it('keep one row of four, ending in "+N" for more, and load only the images on screen', () => {
    const show = renderSections({ attachments: many('file', 4) });
    expect(tiles()).toHaveLength(4);
    expect(screen.queryByTestId('session-panel-attachments-more')).toBeNull();

    show({ attachments: many('image', 6) });
    expect(tiles()).toHaveLength(3);
    expect(state.attachment).toHaveBeenCalledTimes(3);
    const more = screen.getByRole('button', { name: 'Show 3 more attachments' });
    expect(more).toHaveTextContent('+3');
    fireEvent.click(more);
    expect(tiles()).toHaveLength(6);
    expect(state.attachment).toHaveBeenCalledTimes(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer attachments' }));
    expect(tiles()).toHaveLength(3);
  });

  it('say when a preview could not be loaded', async () => {
    state.attachment.mockRejectedValue(new Error('gone'));
    renderSections({ attachments: many('image', 1) });
    expect(await screen.findByText(/1 preview couldn’t be loaded/)).toBeInTheDocument();
  });
});
