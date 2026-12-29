import Link from 'next/link';

export const pastPuzzlesClass =
  'text-sm text-silver-300 underline underline-offset-4 hover:text-silver-100';

/** The way to the archive (ADR 0022). */
export function PastPuzzles({ label }: { label: string }) {
  return (
    <Link href="/archive" className={pastPuzzlesClass}>
      {label}
    </Link>
  );
}
