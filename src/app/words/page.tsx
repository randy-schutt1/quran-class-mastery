import type { Metadata } from 'next';
import { WordsScreen } from '@/features/words/WordsScreen';

export const metadata: Metadata = { title: 'Words' };

export default function Page() {
  return <WordsScreen />;
}
