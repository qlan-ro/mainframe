import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useWorktreeArchive } from '../../lib/archive-session';
import { Btn } from '../ui/btn';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Text } from '../ui/text';

export function ArchiveWorktreeSheet() {
  const request = useWorktreeArchive();
  return request && <ArchiveChoice {...request} />;
}

function ArchiveChoice({ path, stopping, archive }: NonNullable<ReturnType<typeof useWorktreeArchive.getState>>) {
  const [remove, setRemove] = useState(false);
  const close = () => useWorktreeArchive.setState(null, true);
  return (
    <Sheet scroll visible onClose={close}>
      <SheetTitle title="Archive session?" onClose={close} />
      <View className="gap-3 px-5">
        {stopping && <Text className="text-mv-14 text-mv-text">This stops the agent.</Text>}
        <Text className="text-mv-14 text-mv-text">{path}</Text>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: remove }}
          onPress={() => setRemove(!remove)}
          className="min-h-11 flex-row items-center gap-3"
        >
          <View className="size-5 items-center justify-center rounded border border-mv-text">
            {remove && <Text className="text-mv-14 text-mv-text">✓</Text>}
          </View>
          <Text className="text-mv-15 text-mv-text">Delete the worktree if safe</Text>
        </Pressable>
        <Text className="text-mv-14 text-mv-text-2">
          The worker checks for uncommitted changes before deleting the worktree. You can’t undo deletion.
        </Text>
        <Btn
          kind={remove ? 'danger' : 'primary'}
          onPress={() => {
            close();
            archive(remove);
          }}
        >
          {remove ? 'Archive and delete' : 'Archive'}
        </Btn>
        <Btn kind="secondary" onPress={close}>
          Cancel
        </Btn>
      </View>
    </Sheet>
  );
}
