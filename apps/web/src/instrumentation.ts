import type { Instrumentation } from 'next';
import { noteServerError } from '@/lib/server-errors';

/**
 * Next calls this for every error a page or route didn't handle itself. `routePath` is the route's
 * own name, such as `/api/puzzle/[date]`, never the address that was asked for.
 */
export const onRequestError: Instrumentation.onRequestError = (error, _request, context) =>
  noteServerError(context.routePath, error);
