import type { Metadata } from 'next';
import { TranslateScreen } from '@/features/translate/TranslateScreen';

export const metadata: Metadata = { title: 'Translate ayahs' };

export default function Page() {
  return <TranslateScreen />;
}
