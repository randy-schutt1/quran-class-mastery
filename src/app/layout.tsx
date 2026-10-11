import type { Metadata, Viewport } from 'next';
import '@fontsource/scheherazade-new/arabic-400.css';
import '@fontsource/scheherazade-new/arabic-700.css';
import './globals.css';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  title: { default: 'Quran Class Mastery', template: '%s · Quran Class Mastery' },
  description: 'Private study companion for a Quran vocabulary course. Data stays on this device unless you open your profile.',
  applicationName: 'Quran Class Mastery',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Class Mastery', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/icons/apple-touch-icon.png' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f3ea' },
    { media: '(prefers-color-scheme: dark)', color: '#121716' },
  ],
};

// Applies the saved theme before first paint. Only the theme name is read from
// localStorage; all learning data lives in IndexedDB.
const themeScript = `try{var t=localStorage.getItem('qcm-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
