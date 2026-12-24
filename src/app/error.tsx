'use client';
import { useEffect } from 'react';
import { report } from '../lib/report.ts';

export default function Crashed({ error }: { error: Error }) {
  useEffect(() => report('crash', { message: `${error.message} ${error.stack?.split('\n')[1]?.trim() ?? ''}` }), [error]);
  return <main className="wrap grid min-h-dvh place-content-center gap-4 p-6 text-center"><h1 className="font-hand text-3xl">Bad light stopped play.</h1><p>The app hit a problem and we’ve been told. Your points are safe.</p><button className="btn" onClick={() => location.reload()}>Try again</button></main>;
}
