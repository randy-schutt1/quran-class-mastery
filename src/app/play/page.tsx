import type { Metadata } from 'next';
import { PlayScreen } from '@/features/play/PlayScreen';

export const metadata: Metadata = { title: 'Games' };

export default function Page() {
  return <PlayScreen />;
}
