import type { Metadata } from 'next';
import { WelcomeScreen } from '@/features/welcome/WelcomeScreen';

export const metadata: Metadata = { title: 'Set up' };

export default function Page() {
  return <WelcomeScreen />;
}
