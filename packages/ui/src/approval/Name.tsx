const LONGEST = 80;

/**
 * A name someone else chose. `bdi` keeps right-to-left text from reordering what stands beside it. A very long
 * one is cut here and stands in full under "Show IDs".
 */
export function Name({ text, quoted }: { text: string; quoted?: boolean }) {
  const characters = Array.from(text);
  const shown = characters.length > LONGEST ? `${characters.slice(0, LONGEST).join('')}…` : text;
  const name = <bdi className="[overflow-wrap:anywhere]">{shown}</bdi>;
  return quoted ? <>“{name}”</> : name;
}
