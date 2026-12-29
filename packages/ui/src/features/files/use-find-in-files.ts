import type { SearchContentResult } from '@qlan-ro/mainframe-types';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { searchContent, searchFiles } from '@/lib/api/files';
import { placeKey } from '@/lib/place-key';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useListNavigation } from './use-file-search';
import { useSearchAnswer } from './use-search-answer';

/** The most the worker returns. A folder's files are picked out of these. */
const EVERY_NAME = 200;

interface FindProps {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder?: string;
  query: string;
  /** Looks only in this folder. */
  folder: string | null;
}

const openName = (path: string) => emitSurfaceIntent({ type: 'open-file', path, resolved: true });

/** The worker counts lines and columns from 1, the editor from 0. */
const openLine = ({ file, line, column }: SearchContentResult) =>
  emitSurfaceIntent({ type: 'open-file', path: file, resolved: true, line: line - 1, character: column - 1 });

/** A line that has the word twice is one row. */
function onePerLine(hits: SearchContentResult[]): SearchContentResult[] {
  const seen = new Set<string>();
  return hits.filter(({ file, line }) => {
    const key = `${file}:${line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The files with the query in their name, then the lines that contain it, and which one Enter opens. */
export function useFindInFiles({ port, projectId, chatId, draftFolder, query, folder }: FindProps) {
  const place = JSON.stringify([placeKey(port, projectId, chatId, draftFolder), folder]);
  const scope = folderScope(chatId, draftFolder);
  const names = useSearchAnswer((text) => searchFiles(port, projectId, text, scope, folder ? EVERY_NAME : undefined), {
    place,
    query,
    minLength: 1,
    enabled: true,
  });
  const text = useSearchAnswer(
    async (word) =>
      onePerLine(await searchContent(port, projectId, word, folder ?? '.', { chatId, folder: draftFolder })),
    { place, query, minLength: 2, enabled: true },
  );
  const found = names.loading ? [] : names.results;
  const files = folder ? found.filter(({ path }) => path.startsWith(`${folder}/`)) : found;
  /** The worker stopped before it had every name, so files of the folder can be missing. */
  const tooMany = !!folder && found.length >= EVERY_NAME;
  const lines = text.loading ? [] : text.results;
  const openAt = (index: number) =>
    index < files.length ? openName(files[index]!.path) : openLine(lines[index - files.length]!);
  // The text arrives after the names and below them, which leaves the marked row where it is.
  const list = `${place}:${query}:${names.loading}`;
  const navigation = useListNavigation(files.length + lines.length, openAt, list);
  return { query, folder, names, text, files, tooMany, lines, openAt, ...navigation };
}

export type FindInFiles = ReturnType<typeof useFindInFiles>;
