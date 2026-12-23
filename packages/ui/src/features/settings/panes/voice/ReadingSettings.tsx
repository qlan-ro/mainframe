import { useEffect } from 'react';
import { SquareIcon, Volume2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { readAloud, stopReading, useReadAloud } from '@/features/voice/read-aloud';
import { useVoicePrefs } from '@/features/voice/voice-prefs';
import { SettingRow } from '../shared/SettingRow';
import { groupVoices, useSystemVoices } from './system-voices';

const SYSTEM = 'system';
const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SAMPLE = 'This is how I read a reply to you.';
const PLACE = 'voice-settings';

function VoiceSelect() {
  const chosen = useVoicePrefs((s) => s.voice);
  const voices = useSystemVoices();
  const gone = chosen !== null && !voices.some(({ voiceURI }) => voiceURI === chosen);
  return (
    <Select
      value={chosen ?? SYSTEM}
      onValueChange={(next) => useVoicePrefs.setState({ voice: next === SYSTEM ? null : next })}
    >
      <SelectTrigger aria-label="Voice" data-testid="voice-reading-voice" className="w-56 shrink-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={SYSTEM}>System default</SelectItem>
        {gone && <SelectItem value={chosen}>No longer installed</SelectItem>}
        {groupVoices(voices, navigator.languages).map(({ language, voices: group }) => (
          <SelectGroup key={language}>
            <SelectLabel>{language}</SelectLabel>
            {group.map(({ voiceURI, name }) => (
              <SelectItem key={voiceURI} value={voiceURI} data-testid={`voice-reading-voice-${voiceURI}`}>
                {name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

function RateSelect() {
  const rate = useVoicePrefs((s) => s.rate);
  return (
    <Select value={String(rate)} onValueChange={(next) => useVoicePrefs.setState({ rate: Number(next) })}>
      <SelectTrigger aria-label="Speed" data-testid="voice-reading-rate" className="w-36 shrink-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {RATES.map((value) => (
          <SelectItem key={value} value={String(value)} data-testid={`voice-reading-rate-${value}`}>
            {value === 1 ? 'Normal' : `${value}×`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SampleButton() {
  const playing = useReadAloud((s) => s.reading?.place === PLACE);
  useEffect(() => () => void (useReadAloud.getState().reading?.place === PLACE && stopReading()), []);
  return (
    <Button
      size="sm"
      variant="outline"
      data-testid="voice-reading-sample"
      onClick={() => (playing ? stopReading() : void readAloud({ place: PLACE, reply: 'sample' }, SAMPLE))}
    >
      {playing ? <SquareIcon className="fill-current" /> : <Volume2Icon />}
      {playing ? 'Stop' : 'Listen'}
    </Button>
  );
}

export function ReadingSettings() {
  if (typeof speechSynthesis === 'undefined')
    return <p className="text-sm text-muted-foreground">This computer has no system voice.</p>;
  return (
    <div className="flex flex-col">
      <SettingRow title="Voice" description="More voices can be added in System Settings, under Accessibility.">
        <VoiceSelect />
      </SettingRow>
      <SettingRow title="Speed" description="A change applies from the next paragraph.">
        <RateSelect />
      </SettingRow>
      <SettingRow title="Try it" description={`“${SAMPLE}”`}>
        <SampleButton />
      </SettingRow>
    </div>
  );
}
