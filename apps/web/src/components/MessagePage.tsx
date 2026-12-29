import type { ReactNode } from 'react';

interface Props {
  title: string;
  children: ReactNode;
  /** The one way on from here: a link or button styled with `messageActionClass`. */
  action: ReactNode;
}

export const messageActionClass = 'rounded-xl bg-metal px-10 py-3 font-semibold text-bg';

/** A full-screen message under the Fibble name: offline, page not found, something went wrong. */
export function MessagePage({ title, children, action }: Props) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 px-6 text-center">
      <p className="font-display text-4xl font-semibold tracking-tight text-metal">Fibble</p>
      <h1 className="text-lg text-silver-100">{title}</h1>
      <p className="text-silver-300">{children}</p>
      {action}
    </main>
  );
}
