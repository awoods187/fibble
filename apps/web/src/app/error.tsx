'use client';

import { ErrorMessage } from '@/components/ErrorMessage';

/** Replaces a page that failed to load or crashed. The root layout still renders around it. */
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return <ErrorMessage error={error} />;
}
