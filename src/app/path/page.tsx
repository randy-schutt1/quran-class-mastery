import type { Metadata } from 'next';
import { PathScreen } from '@/features/path/PathScreen';

export const metadata: Metadata = { title: 'Path' };

export default function Page() {
  return <PathScreen />;
}
