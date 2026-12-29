import type { Metadata } from 'next';
import { MessagePage, messageActionClass } from '@/components/MessagePage';

export const metadata: Metadata = { title: 'Offline · Fibble' };

/** Shown by the service worker when a page can't load (PRD F10). */
export default function OfflinePage() {
  return (
    <MessagePage
      title="You’re offline."
      action={
        // A full page load on purpose: it retries the network instead of a client-side route.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/" className={messageActionClass}>
          Try again
        </a>
      }
    >
      Fibble needs a connection to check your answers. Your progress and streak are saved on this
      device, so you can pick up where you left off.
    </MessagePage>
  );
}
