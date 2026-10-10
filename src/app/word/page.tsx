import type { Metadata } from 'next';
import { WordScreen } from '@/features/words/WordScreen';

export const metadata: Metadata = { title: 'Word' };

export default function Page() {
  return <WordScreen />;
}
