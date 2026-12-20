"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="grid justify-items-start gap-3">
      <h1>The shop data could not be loaded</h1>
      <p className="text-muted">
        The database may still be starting. Wait a moment, then try again.
      </p>
      <button
        onClick={reset}
        className="min-h-11 rounded-lg border border-control px-4 font-medium"
      >
        Try again
      </button>
    </div>
  );
}
