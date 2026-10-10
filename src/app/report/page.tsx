import type { Metadata } from 'next';
import { ReportScreen } from '@/features/progress/ReportScreen';

export const metadata: Metadata = { title: 'Weekly report' };

export default function Page() {
  return <ReportScreen />;
}
