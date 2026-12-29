'use client';

import { ErrorMessage } from '@/components/ErrorMessage';
import './globals.css';

/** The last resort, when the root layout itself fails. It replaces the whole document. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <title>Something went wrong · Fibble</title>
        <ErrorMessage error={error} />
      </body>
    </html>
  );
}
