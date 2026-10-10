import type { Metadata } from 'next';
import { LessonScreen } from '@/features/path/LessonScreen';

export const metadata: Metadata = { title: 'Lesson' };

export default function Page() {
  return <LessonScreen />;
}
