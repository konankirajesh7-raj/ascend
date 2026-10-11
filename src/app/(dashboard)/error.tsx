'use client';
export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div role="alert" className="mx-auto max-w-lg rounded-xl border border-danger/20 bg-danger/10 p-6 text-center"><h2 className="text-lg font-semibold">Something went wrong</h2><p className="mt-2 text-sm text-muted">Your data is safe. Try loading this section again.</p><button onClick={reset} className="mt-4 rounded-lg bg-surface-3 px-4 py-2">Try again</button></div>;
}
