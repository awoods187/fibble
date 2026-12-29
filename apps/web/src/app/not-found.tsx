import type { Metadata } from 'next';
import Link from 'next/link';
import { MessagePage, messageActionClass } from '@/components/MessagePage';

export const metadata: Metadata = { title: 'Page not found · Fibble' };

/** Any address that isn't a page. Next sends it with a 404 status and `noindex`. */
export default function NotFound() {
  return (
    <MessagePage
      title="Page not found."
      action={
        <Link href="/" className={messageActionClass}>
          Play today’s Fibble
        </Link>
      }
    >
      The link may be old or mistyped.
    </MessagePage>
  );
}
