import { act, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { vi } from 'vitest';
import type { WebPage } from '@qlan-ro/mainframe-types';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { PageView } from '@/lib/host/PageView';
import { ImageRegion } from '@/features/viewers/ImageRegion';
import { useFileNotes } from '@/features/editor/inline-comments/use-file-notes';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
import { usePreviewCapture } from '@/features/preview/use-preview-capture';
import { PageFrame } from '@/features/preview/PageFrame';
import { fakePreviewHandle } from '@/features/preview/__tests__/fake-preview-handle';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { usePlaceDraftNotes } from '@/features/review/use-place-draft-notes';
import { SendControls } from '@/features/chat/composer/send/SendControls';
import { useSubmitComposition } from '@/features/chat/composer/send/use-submit-composition';
import { ComposerPrimitive } from '@assistant-ui/react';

export const preview = fakePreviewHandle();
const host = new FakeHostBridge();
host.preview.mount = () => preview.handle;
export function Preview() {
  const [page, setPage] = useState<WebPage | null>(null);
  const { pointing, note } = usePreviewCapture(page, true);
  return (
    <PageFrame
      address={{ seedUrl: null, enabled: true }}
      handle={page}
      device="desktop"
      onDeviceChange={() => undefined}
      pointing={pointing}
      facts={[]}
    >
      <HostProvider host={host}>
        <PageView url="http://localhost:3000" device="desktop" visible onPage={setPage}>
          {note}
        </PageView>
      </HostProvider>
    </PageFrame>
  );
}

export async function capture() {
  const inspect = screen.getByTestId('tab-capture');
  fireEvent.click(inspect);
  await act(async () => void fireEvent.keyDown(inspect, { key: 'Enter' }));
}

export const addPicked = () => fireEvent.click(screen.getByTestId('picked-note-save'));

/** jsdom has no layout and no canvas. */
export function stubPictures() {
  for (const side of ['naturalWidth', 'naturalHeight'] as const)
    vi.spyOn(HTMLImageElement.prototype, side, 'get').mockReturnValue(10);
  for (const side of ['clientWidth', 'clientHeight'] as const)
    vi.spyOn(HTMLElement.prototype, side, 'get').mockReturnValue(10);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
}

export function Picture() {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <img alt="" />
      {open && <ImageRegion mode="comment" close={() => setOpen(false)} />}
    </div>
  );
}

export function notePicture(note: string) {
  fireEvent.keyDown(screen.getByTestId('image-select'), { key: 'Enter' });
  fireEvent.change(screen.getByTestId('picked-note-input'), { target: { value: note } });
}

export function project(projectId = 'p1') {
  act(() => useActiveBasesStore.setState({ tree: { projectId, daemonId: 'local', port: 1, draftFolder: undefined } }));
}

export function FileEditor() {
  const model = useFileNotes({ filePath: 'a.ts', source: 'hello' });
  const [note] = model.notes;
  return note ? (
    <InlineCommentWidget
      text={note.text}
      onTextChange={(text) => model.setText(note.id, text)}
      onSave={() => model.addToMessage(note.id)}
      onClose={() => model.closeNote(note.id)}
      onDelete={() => model.deleteNote(note.id)}
    />
  ) : (
    <button onClick={() => model.addNote({ startLine: 1, endLine: 1, lineContent: 'hello' })}>Comment</button>
  );
}

export function Editor() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(!open)}>Toggle file</button>
      {open && <FileEditor />}
    </>
  );
}

export function comment(text = 'unfinished') {
  fireEvent.click(screen.getByText('Comment'));
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: text } });
}

export function Controls() {
  usePlaceDraftNotes(true);
  const submit = useSubmitComposition();
  return (
    <ComposerPrimitive.Root
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <ComposerPrimitive.Input data-testid="field" />
      <SendControls submit={submit} />
    </ComposerPrimitive.Root>
  );
}
