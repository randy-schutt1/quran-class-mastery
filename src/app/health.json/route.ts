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
    // Whether this build knows where the sync database is. Sync itself is off
    // on every device until the owner turns it on there.
    cloud: process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ? 'sync-available' : 'not-configured',
    storage: 'browser-indexeddb (checked client-side, not by this endpoint)',
  });
}
