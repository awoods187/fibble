'use client';

import { useEffect } from 'react';
import { trackErrorPage } from '@/lib/client/analytics';
import { MessagePage, messageActionClass } from './MessagePage';

/**
 * What a player sees when a page breaks (`app/error.tsx` and `app/global-error.tsx`). It never
 * shows the error itself. "Try again" reloads the whole page rather than using Next's `retry`:
 * that also fixes a tab left open across a deploy, and the browser shows that it's trying.
 * Nothing is lost, because the game is saved in the browser after every move.
 */
export function ErrorMessage({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => trackErrorPage(error), [error]);
  return (
    <MessagePage
      title="Something went wrong."
      action={
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={messageActionClass}
        >
          Try again
        </button>
      }
    >
      That’s our fault, not yours. Your progress and streak are saved on this device, so try again
      now or in a few minutes.
    </MessagePage>
  );
}
