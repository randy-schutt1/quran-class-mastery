import type { Metadata } from 'next';
import { AyahsScreen } from '@/features/ayahs/AyahsScreen';

export const metadata: Metadata = { title: 'Words in ayahs' };

export default function Page() {
  return <AyahsScreen />;
}
