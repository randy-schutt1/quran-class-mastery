// Static health descriptor. It reports the build only: a server (or a static
// file) cannot see a browser's IndexedDB, so storage health is checked in the
// browser on the Health page and in Owner tools.
export const dynamic = 'force-static';

export function GET() {
  return Response.json({
    app: 'quran-class-mastery',
    version: process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0',
    mode: 'local',
    server: 'static',
    cloud: 'not-configured',
    storage: 'browser-indexeddb (checked client-side, not by this endpoint)',
  });
}
