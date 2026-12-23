import { useEffect, useState } from 'react';

export interface VoiceGroup {
  readonly language: string;
  readonly voices: readonly SpeechSynthesisVoice[];
}

const primary = (tag: string) => tag.split(/[-_]/)[0]!.toLowerCase();

function nameOf(tag: string): string {
  try {
    return new Intl.DisplayNames(undefined, { type: 'language' }).of(tag.replace('_', '-')) ?? tag;
  } catch {
    return tag;
  }
}

/** The person's own languages first, then the rest by name. */
export function groupVoices(voices: readonly SpeechSynthesisVoice[], own: readonly string[]): VoiceGroup[] {
  const byTag = new Map<string, SpeechSynthesisVoice[]>();
  for (const voice of voices) byTag.set(voice.lang, [...(byTag.get(voice.lang) ?? []), voice]);
  const languages = own.map(primary);
  const rank = (tag: string) => {
    const at = languages.indexOf(primary(tag));
    return at < 0 ? languages.length : at;
  };
  return [...byTag]
    .map(([tag, group]) => ({ tag, language: nameOf(tag), voices: group }))
    .sort((a, b) => rank(a.tag) - rank(b.tag) || a.language.localeCompare(b.language));
}

/** The browser fills its list some time after the first question, and says when. */
export function useSystemVoices(): readonly SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<readonly SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const read = () => setVoices(speechSynthesis.getVoices());
    read();
    speechSynthesis.addEventListener('voiceschanged', read);
    return () => speechSynthesis.removeEventListener('voiceschanged', read);
  }, []);
  return voices;
}
