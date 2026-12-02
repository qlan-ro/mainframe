/**
 * The pages a web search found. Claude Code's WebSearch result says them on a line of its own, `Links: ` and a JSON
 * list of `{ title, url }` (one line per search it ran), around the summary text; "No links found." when there were
 * none. Codex sends no results. Pure.
 */
export interface WebSource {
  readonly title: string;
  readonly url: string;
}

const LINKS = /^Links: (\[.*\])\s*$/;

function sourcesOf(json: string): WebSource[] | undefined {
  try {
    const list: unknown = JSON.parse(json);
    if (!Array.isArray(list)) return undefined;
    return list.flatMap((entry) => {
      const { title, url } = (entry ?? {}) as Record<string, unknown>;
      return typeof url === 'string' && /^https?:\/\//.test(url)
        ? [{ url, title: typeof title === 'string' && title.trim() ? title.trim() : url }]
        : [];
    });
  } catch {
    return undefined;
  }
}

/** What the result says for the model alone: its heading and its reminder to cite the sources. */
const FOR_THE_MODEL = /^(Web search results for query: .*|REMINDER: You MUST include the sources above.*)$/;

/** The sources, each page once, and the text without the lines that listed them or that speak to the model. */
export function webSources(text: string): { sources: WebSource[]; text: string } {
  const sources = new Map<string, WebSource>();
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    const match = LINKS.exec(line);
    const found = match && sourcesOf(match[1]!);
    if (!found) {
      if (!FOR_THE_MODEL.test(line)) kept.push(line);
      continue;
    }
    for (const source of found) if (!sources.has(source.url)) sources.set(source.url, source);
  }
  // With no pages to list, the result stays as it came.
  if (!sources.size) return { sources: [], text };
  return {
    sources: [...sources.values()],
    text: kept
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  };
}
