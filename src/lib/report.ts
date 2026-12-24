// Tells our own server when the app crashes or a phone had to catch up, so we hear about problems nobody writes in about.
// No name, email or message is sent, and email addresses are removed from error text.
let sent = 0;
export function report(kind: 'crash' | 'caught_up' | 'rebuilt', detail: { message?: string; ms?: number } = {}) {
  if (typeof window === 'undefined' || ++sent > 20) return;
  const body = JSON.stringify({ kind, ms: detail.ms === undefined ? undefined : Math.round(detail.ms), message: detail.message?.replace(/\S+@\S+/g, '[email]').slice(0, 300) });
  // After an outage everyone returns together, so the reports are spread over 20 seconds.
  setTimeout(() => void fetch('/api/report', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body }).catch(() => {}), kind === 'crash' ? 0 : Math.random() * 20_000);
}
export function watchForCrashes() {
  const crash = (e: unknown) => { const err = e as Error | undefined; report('crash', { message: `${err?.message ?? String(e)} ${err?.stack?.split('\n')[1]?.trim() ?? ''}` }); };
  const onError = (e: ErrorEvent) => { if (e.error) crash(e.error); }, onReject = (e: PromiseRejectionEvent) => crash(e.reason);
  addEventListener('error', onError); addEventListener('unhandledrejection', onReject);
  return () => { removeEventListener('error', onError); removeEventListener('unhandledrejection', onReject); };
}
