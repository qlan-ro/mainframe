import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  linkedFilesTitle,
  worktreeVerdict,
  type WorktreeVerdict,
} from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { checkArchive } from '../../lib/api';
import { archiveWarning, useWorktreeArchive } from '../../lib/archive-session';
import { worktreeLabel } from '../../lib/worktree-label';
import { useChatsStore } from '../../store/chats';
import { Btn } from '../ui/btn';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Text } from '../ui/text';

const SHOWN_FILES = 5;

export function ArchiveWorktreeSheet() {
  const request = useWorktreeArchive();
  return request && <ArchiveChoice key={request.chat.id} {...request} />;
}

/** The worker's answer on whether the worktree can go. Undefined while it checks. */
function useVerdict(chatId: string, path: string): WorktreeVerdict | undefined {
  const [verdict, setVerdict] = useState<WorktreeVerdict>();
  useEffect(() => {
    let current = true;
    void checkArchive(chatId)
      .catch(() => null)
      .then((check) => {
        if (current) setVerdict(worktreeVerdict(check, path));
      });
    return () => {
      current = false;
    };
  }, [chatId, path]);
  return verdict;
}

function DeleteCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel="Delete worktree"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      className="min-h-11 flex-row items-center gap-3"
    >
      <View className="size-5 items-center justify-center rounded border border-mv-text">
        {checked && <Text className="text-mv-14 text-mv-text">✓</Text>}
      </View>
      <Text className="text-mv-15 text-mv-text">Delete worktree</Text>
    </Pressable>
  );
}

function ArchiveChoice({ chat, path, archive }: NonNullable<ReturnType<typeof useWorktreeArchive.getState>>) {
  const verdict = useVerdict(chat.id, path);
  const [checked, setChecked] = useState(false);
  const remove = checked && !!verdict?.safe;
  // It can start or finish working while the sheet is open.
  const warning = useChatsStore((s) => archiveWarning(s.chats.find(({ id }) => id === chat.id) ?? chat));
  const close = () => useWorktreeArchive.setState(null, true);
  return (
    <Sheet scroll visible onClose={close}>
      <SheetTitle title="Archive session?" onClose={close} />
      <View className="gap-3 px-5">
        {warning !== '' && <Text className="text-mv-14 text-mv-text">{warning}</Text>}
        <Text accessibilityLiveRegion="polite" className="text-mv-14 text-mv-text">
          {`Worktree “${worktreeLabel({ worktreePath: path })}”${verdict?.safe === false ? ' stays' : ''}. ${verdict ? [verdict.warning, verdict.message].filter(Boolean).join(' ') : 'Checking for unsaved work…'}`}
        </Text>
        {verdict && verdict.files.length > 0 && (
          <View className="gap-1 rounded-mv-md border border-mv-border px-3 py-2">
            <Text className="text-mv-14 text-mv-text">{linkedFilesTitle(verdict.files.length)}</Text>
            {verdict.files.slice(0, SHOWN_FILES).map(({ path: file }) => (
              <Text key={file} numberOfLines={1} ellipsizeMode="middle" className="text-mv-13 text-mv-text-2">
                {file}
              </Text>
            ))}
            {verdict.files.length > SHOWN_FILES && (
              <Text className="text-mv-13 text-mv-text-2">{`and ${verdict.files.length - SHOWN_FILES} more`}</Text>
            )}
          </View>
        )}
        {verdict?.safe && <DeleteCheckbox checked={checked} onChange={setChecked} />}
        <Btn
          kind={remove ? 'danger' : 'primary'}
          onPress={() => {
            close();
            archive(remove);
          }}
        >
          {remove ? 'Archive and delete worktree' : 'Archive'}
        </Btn>
        <Btn kind="secondary" onPress={close}>
          Cancel
        </Btn>
      </View>
    </Sheet>
  );
}
