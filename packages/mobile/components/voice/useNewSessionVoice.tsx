import { useEffect, useState } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { newSessionVoice } from '../../lib/voice/new-session-voice';
import { expectAnswer, isVoiceIn, leaveVoice, sendAloud } from '../../lib/voice/voice-session';
import { useDraftSending } from '../../store/composer-drafts';
import { activeServer } from '../../store/servers';
import { VoiceElsewhere } from './VoiceBar';
import { VoiceButton } from './VoiceButton';
import { VoiceSlot } from './VoiceSlot';

/** `voiceChat`: the session voice already follows. */
type SendFirst = (voiceChat?: string) => Promise<Chat | undefined>;

const NONE = {
  panel: <VoiceElsewhere />,
  button: null,
  send: () => false,
  around: (_text: string, send: SendFirst) => send(),
};

/** Voice before the session exists. `show` opens the session that the first message created. */
export function useNewSessionVoice(draftKey: string, projectId: string | null, show: (chat: Chat) => void) {
  // One for as long as the screen is open: a change of mode must find the session a send is creating.
  const [voice] = useState(() => {
    const server = activeServer();
    return server && projectId ? newSessionVoice({ draftKey, projectId, server, show }) : null;
  });
  const sending = useDraftSending(draftKey);
  useEffect(() => {
    if (!voice) return;
    return () => {
      if (!voice.target.inUse) leaveVoice(voice.subject.id);
    };
  }, [voice]);
  if (!voice) return NONE;
  const { subject, target } = voice;
  return {
    panel: <VoiceSlot subject={subject} />,
    button: sending ? null : <VoiceButton subject={subject} />,
    /** Sends typed text aloud. False when voice is not on here, or cannot take it now. */
    send: (text: string) => sendAloud(subject.id, text),
    /** Runs an ordinary first message. While voice is on here it goes along, and reads the answer. */
    around(text: string, send: SendFirst) {
      if (!isVoiceIn(subject.id)) return send();
      return target.around((voiceChat) => {
        expectAnswer(subject.id, text);
        return send(voiceChat);
      });
    },
  };
}
