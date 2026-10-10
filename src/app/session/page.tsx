import type { Metadata } from 'next';
import { SessionScreen } from '@/features/session/SessionScreen';

export const metadata: Metadata = { title: 'Session' };

export default function Page() {
  return <SessionScreen />;
}
