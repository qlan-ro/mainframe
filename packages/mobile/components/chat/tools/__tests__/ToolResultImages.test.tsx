import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import type { ToolResultImage } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('../../../ui/spin', () => ({ Spin: ({ testID }: { testID?: string }) => <i data-testid={testID} /> }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }));
vi.mock('expo-haptics', () => ({ notificationAsync: vi.fn(), NotificationFeedbackType: { Success: 'success' } }));

vi.mock('../../../../lib/api', () => ({ getToolResultContent: vi.fn() }));
vi.mock('../FileTypeIcon', () => ({ FileTypeIcon: () => null }));
const cache = vi.hoisted(() => ({ load: vi.fn(), peek: vi.fn() }));
vi.mock('../../../../lib/tool-images', () => ({ loadToolImage: cache.load, peekToolImage: cache.peek }));

import { ToolResultImages } from '../ToolResultImages';
import { ReadFileCard } from '../ReadFileCard';
import { DefaultToolCard } from '../DefaultToolCard';
import { MCPToolCard } from '../MCPToolCard';

const reference = (index: number): ToolResultImage => ({
  mediaType: 'image/png',
  data: '',
  uri: `/api/chats/chat_1/tool-result/toolu_1/images/${index}?v=0123456789abcdef`,
});
const inline = (data: string): ToolResultImage => ({ mediaType: 'image/png', data });
const pixels = (data: string) => ({ mediaType: 'image/png', data });

const deferred = () => {
  let resolve!: (value: ToolResultImage) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<ToolResultImage>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** A cache that behaves like the real one: one answer per reference, remembered once it settles. */
function fakeCache(answers: Record<string, Array<Promise<ToolResultImage> | ToolResultImage>>) {
  const settled = new Map<string, ToolResultImage>();
  const next = { ...answers };
  cache.load.mockImplementation(async (uri: string) => {
    const queue = next[uri]!;
    const answer = queue.length > 1 ? queue.shift()! : queue[0]!;
    const image = await answer;
    settled.set(uri, image);
    return image;
  });
  cache.peek.mockImplementation((uri: string) => settled.get(uri));
}

beforeEach(() => {
  cache.load.mockReset();
  cache.peek.mockReset().mockReturnValue(undefined);
});
afterEach(cleanup);

const sources = (view: ReturnType<typeof render>) =>
  Array.from(view.container.querySelectorAll('img')).map((img) => img.getAttribute('src'));

describe('inline tool images', () => {
  it('shows the pixels at once, without touching the daemon', () => {
    const view = render(<ToolResultImages images={[inline('AAAA')]} />);
    expect(sources(view)).toEqual(['data:image/png;base64,AAAA']);
    expect(cache.load).not.toHaveBeenCalled();
  });

  it('opens the gallery on the tapped image', () => {
    const view = render(<ToolResultImages images={[inline('AAAA'), inline('BBBB')]} />);
    fireEvent.click(view.getAllByLabelText('Open image')[1]!);
    // Thumbnails plus the gallery's current image.
    expect(sources(view)).toEqual([
      'data:image/png;base64,AAAA',
      'data:image/png;base64,BBBB',
      'data:image/png;base64,BBBB',
    ]);
  });

  it('renders nothing for a result without images', () => {
    expect(render(<ToolResultImages images={undefined} />).container.firstChild).toBeNull();
    expect(render(<ToolResultImages images={[]} />).container.firstChild).toBeNull();
  });
});

describe('deferred tool images', () => {
  it('shows a placeholder while the pixels load, then the image', async () => {
    const pending = deferred();
    cache.load.mockReturnValue(pending.promise);
    const view = render(<ToolResultImages images={[reference(0)]} />);

    expect(view.getByTestId('mf-tool-image-loading')).toBeTruthy();
    expect(sources(view)).toEqual([]);
    expect(cache.load).toHaveBeenCalledWith(reference(0).uri);

    await act(async () => pending.resolve(pixels('AAAA')));

    expect(view.queryByTestId('mf-tool-image-loading')).toBeNull();
    expect(sources(view)).toEqual(['data:image/png;base64,AAAA']);
  });

  it('shows an image already in the cache without a placeholder', () => {
    cache.peek.mockReturnValue(pixels('CACHED'));
    cache.load.mockResolvedValue(pixels('CACHED'));
    const view = render(<ToolResultImages images={[reference(0)]} />);
    expect(view.queryByTestId('mf-tool-image-loading')).toBeNull();
    expect(sources(view)).toEqual(['data:image/png;base64,CACHED']);
  });

  it('turns a failure into a tap-to-retry, and the retry fetches again', async () => {
    const failing = deferred();
    cache.load.mockReturnValueOnce(failing.promise);
    const view = render(<ToolResultImages images={[reference(0)]} />);
    await act(async () => failing.reject(new Error('Disconnected')));

    expect(view.getByLabelText('Retry image')).toBeTruthy();
    expect(sources(view)).toEqual([]);

    cache.load.mockResolvedValueOnce(pixels('AAAA'));
    await act(async () => fireEvent.click(view.getByLabelText('Retry image')));

    expect(cache.load).toHaveBeenCalledTimes(2);
    expect(view.queryByLabelText('Retry image')).toBeNull();
    expect(sources(view)).toEqual(['data:image/png;base64,AAAA']);
  });

  it('shows the original pixels in the gallery and fetches the next image when the gallery reaches it', async () => {
    const second = deferred();
    fakeCache({ [reference(0).uri!]: [pixels('AAAA')], [reference(1).uri!]: [second.promise] });
    const view = render(<ToolResultImages images={[reference(0), reference(1)]} />);
    await act(async () => {});

    await act(async () => fireEvent.click(view.getByLabelText('Open image')));
    expect(sources(view)).toEqual(['data:image/png;base64,AAAA', 'data:image/png;base64,AAAA']);

    await act(async () => second.resolve(pixels('BBBB')));
    expect(sources(view)).toContain('data:image/png;base64,BBBB');
  });

  it('keeps a failed image retryable inside the gallery', async () => {
    const failing = deferred();
    fakeCache({ [reference(0).uri!]: [failing.promise, pixels('AAAA')] });
    const view = render(<ToolResultImages images={[reference(0)]} />);
    await act(async () => failing.reject(new Error('offline')));
    expect(view.getByLabelText('Retry image')).toBeTruthy();

    await act(async () => fireEvent.click(view.getByLabelText('Retry image')));
    await act(async () => fireEvent.click(view.getByLabelText('Open image')));

    expect(sources(view)).toEqual(['data:image/png;base64,AAAA', 'data:image/png;base64,AAAA']);
  });
});

describe('tool cards', () => {
  it('shows a Read result image inside the opened card, inline or deferred', async () => {
    fakeCache({ [reference(1).uri!]: [pixels('DEFERRED')] });
    const view = render(
      <ReadFileCard
        toolCallId="toolu_1"
        args={{ file_path: '/tmp/shot.png' }}
        result={{ content: '', isError: false, images: [inline('INLINE'), reference(1)] }}
      />,
    );
    expect(sources(view)).toEqual([]);

    await act(async () => fireEvent.click(view.getByTestId('mf-tool-card-header')));

    expect(sources(view)).toEqual(['data:image/png;base64,INLINE', 'data:image/png;base64,DEFERRED']);
  });

  it('shows the images of an unknown tool and of an MCP tool in the opened card', async () => {
    const result = { content: '', isError: false, images: [inline('SHOT')] };
    const generic = render(<DefaultToolCard toolName="Screenshot" toolCallId="t1" args={{}} result={result} />);
    await act(async () => fireEvent.click(within(generic.container).getByTestId('mf-tool-card-header')));
    expect(sources(generic)).toEqual(['data:image/png;base64,SHOT']);

    const mcp = render(<MCPToolCard toolName="mcp__browser__shot" toolCallId="t2" args={{}} result={result} />);
    await act(async () => fireEvent.click(within(mcp.container).getByTestId('mf-tool-card-header')));
    expect(sources(mcp)).toEqual(['data:image/png;base64,SHOT']);
  });

  it('leaves a text-only Read result as it was', async () => {
    const view = render(
      <ReadFileCard
        toolCallId="toolu_1"
        args={{ file_path: '/tmp/a.ts' }}
        result={{ content: 'one\ntwo', isError: false }}
      />,
    );
    await act(async () => fireEvent.click(view.getByTestId('mf-tool-card-header')));
    expect(view.queryByTestId('mf-tool-result-images')).toBeNull();
    expect(view.getByText('two')).toBeTruthy();
  });
});
