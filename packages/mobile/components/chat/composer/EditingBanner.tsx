import { Pencil } from 'lucide-react-native';
import { Text } from '../../ui/text';
import { BoxLine } from './BoxLine';

export function EditingBanner({ onCancel }: { onCancel?: () => void }) {
  return (
    <BoxLine icon={Pencil} closeLabel="Cancel editing" closeTestID="composer-cancel-edit" onClose={onCancel}>
      <Text numberOfLines={1} className="flex-1 text-mv-15 font-medium text-mv-text">
        Editing queued message<Text className="font-normal text-mv-text-3"> · stays queued</Text>
      </Text>
    </BoxLine>
  );
}
