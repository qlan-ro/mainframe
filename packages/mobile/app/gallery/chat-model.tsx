import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { Composer } from '../../components/chat/Composer';
import { ComposerSheets } from '../../components/chat/composer/ComposerSheets';
import { permDef, type CatalogProvider } from '../../components/chat/composer/config-data';
import type { ComposerConfig } from '../../components/chat/composer/useComposerConfig';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT } from '../../gallery/fixtures';
import { composerDraftKey } from '../../store/composer-drafts';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';
import { MV_ADAPTERS } from '../../theme/tokens';

/** Mirrors the daemon's installed adapters (Claude Code, Codex) — one catalog shared by the model/effort/perm sheet pages. */
export const MV_COMPOSER_PROVIDERS: CatalogProvider[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    color: MV_ADAPTERS.claude!.c,
    planMode: true,
    models: [
      { id: 'opus-4.1', label: 'Opus 4.1', supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
      { id: 'sonnet-4.5', label: 'Sonnet 4.5', supportedEfforts: ['low', 'medium', 'high'] },
      { id: 'haiku-4', label: 'Haiku 4', supportedEfforts: [] },
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    color: MV_ADAPTERS.codex!.c,
    planMode: false,
    models: [
      { id: 'gpt-5', label: 'GPT-5', supportedEfforts: ['low', 'medium', 'high', 'xhigh'] },
      { id: 'gpt-5-mini', label: 'GPT-5 mini', supportedEfforts: ['low', 'medium', 'high'] },
    ],
  },
];

export const MV_COMPOSER_CONFIG: ComposerConfig = {
  providers: MV_COMPOSER_PROVIDERS,
  resolvedAdapterId: 'claude',
  providerColor: MV_COMPOSER_PROVIDERS[0]!.color,
  modelId: 'sonnet-4.5',
  resolvedModelId: 'sonnet-4.5',
  modelLabel: 'Sonnet 4.5',
  effort: 'high',
  effortLabel: 'High',
  effortLocked: false,
  supportedEfforts: ['low', 'medium', 'high'],
  effortForModel: (m) => (m.supportedEfforts.length ? { value: 'high', label: 'High', locked: false } : null),
  permissionMode: 'acceptEdits',
  perm: permDef('acceptEdits'),
  planMode: false,
  planSupported: true,
  features: [
    { key: 'fast', label: 'Fast mode', note: 'Faster output; may draw on usage credits', on: false },
    {
      key: 'adaptiveThinking',
      label: 'Adaptive thinking',
      note: 'Claude decides when and how much to think',
      on: true,
    },
  ],
  providerLocked: false,
  providerLockNote: null,
  providerSwitchable: false,
  setProvider: () => {},
  switchProvider: () => {},
  setModel: () => {},
  setEffort: () => {},
  setPermission: () => {},
  setFeature: () => {},
  togglePlan: () => {},
};

export default function GalleryChatModel() {
  useForceColorScheme('light');

  useEffect(() => {
    useChatsStore.getState().addChat(MV_CHAT);
    return () => useChatsStore.getState().removeChat(MV_CHAT.id);
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-chat-model" className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={MV_CHAT} isWorking={false} />
      <View className="flex-1" />
      <Composer
        onSend={() => {}}
        draftKey={composerDraftKey(null, 'gallery')}
        chatId={MV_CHAT.id}
        projectId={MV_CHAT.projectId}
        adapterId={MV_CHAT.adapterId}
      />
      <ComposerSheets config={MV_COMPOSER_CONFIG} active="model" onClose={() => {}} testID="gallery-chat-model-sheet" />
    </View>
  );
}
