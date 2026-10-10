import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="py-10">
      <h1 className="text-2xl font-bold">That page does not exist</h1>
      <p className="mt-2 text-sm text-ink-soft">The address may be mistyped, or the link is from an older version of the app.</p>
      <Link href="/" className="mt-4 inline-flex min-h-11 items-center rounded-[10px] bg-emerald px-4 font-semibold text-on-emerald">
        Go to Today
      </Link>
    </div>
  );
}
