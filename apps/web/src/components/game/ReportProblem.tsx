'use client';

import { type LieIndex, REPORT_REASON_LABELS, type ReportReason, reasonsFor } from '@fibble/shared';
import { useEffect, useRef, useState } from 'react';
import { submitReport } from '@/lib/client/api';

interface Props {
  date: string;
  /** 1-based round number. */
  round: number;
  card: LieIndex;
  isLie: boolean;
  /** Which cards were shown, in case the round is replaced. */
  fingerprint: string;
}

/** "Report a problem" on a revealed card (PRD F11): pick a reason and it's sent. */
export function ReportProblem({ date, round, card, isLie, fingerprint }: Props) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const doneRef = useRef<HTMLParagraphElement>(null);
  const id = `report-${round}-${card}`;

  // The button that had focus is gone once a report is sent.
  useEffect(() => {
    if (status === 'sent') doneRef.current?.focus();
  }, [status]);

  const send = async (reason: ReportReason) => {
    if (status === 'sending') return;
    setStatus('sending');
    try {
      await submitReport({ date, round, card, reason, fingerprint });
      setStatus('sent');
    } catch {
      setStatus('failed');
    }
  };

  if (status === 'sent') {
    return (
      <p ref={doneRef} tabIndex={-1} role="status" className="text-xs text-silver-300 outline-none">
        ✓ Thanks. We’ll check this card.
      </p>
    );
  }
  return (
    <div className="mt-auto flex flex-col items-start gap-2 text-xs">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Report a problem with card ${card + 1}`}
        onClick={() => setOpen(!open)}
        className="-mx-2 -my-1 px-2 py-2 text-silver-500 underline underline-offset-2 hover:text-silver-300"
      >
        Report a problem
      </button>
      <div id={id} hidden={!open}>
        <div role="group" aria-label="What’s wrong?" className="flex flex-wrap gap-2">
          {reasonsFor(isLie).map((reason) => (
            <button
              key={reason}
              type="button"
              aria-disabled={status === 'sending'}
              onClick={() => void send(reason)}
              className="rounded-full border border-border px-3 py-2 text-silver-300 hover:border-silver-500 aria-disabled:opacity-50"
            >
              {REPORT_REASON_LABELS[reason]}
            </button>
          ))}
        </div>
      </div>
      {status === 'failed' && (
        <p role="alert" className="text-fib">
          Couldn’t send that. Please try again.
        </p>
      )}
    </div>
  );
}
