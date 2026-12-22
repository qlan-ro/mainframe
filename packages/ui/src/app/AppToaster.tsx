import { Toaster } from '@/components/ui/sonner';

export default function AppToaster() {
  return (
    <Toaster position="top-center" offset={{ top: 56 }} mobileOffset={{ top: 56 }} gap={9} visibleToasts={5} expand />
  );
}
