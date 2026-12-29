/**
 * Today's puzzle came out while this page was open. Playing it is a full page load, which also
 * picks up any new version of the app.
 */
export function PlayToday({ className, label }: { className: string; label: string }) {
  return (
    <button type="button" onClick={() => window.location.reload()} className={className}>
      {label}
    </button>
  );
}

/** In place of the countdown, or of "No Fibble today". */
export function TodayReady() {
  return (
    <div className="flex flex-col items-center gap-3">
      <p role="status" className="text-center text-sm text-silver-300">
        Today’s Fibble is ready.
      </p>
      <PlayToday label="Play" className="rounded-xl bg-metal px-10 py-3 font-semibold text-bg" />
    </div>
  );
}
