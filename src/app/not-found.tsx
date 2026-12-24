import Link from 'next/link';
export default function NotFound() {
  return <main className="wrap grid min-h-dvh place-content-center gap-4 p-6 text-center"><p className="font-hand text-4xl">That one went for byes.</p><p className="text-muted">This page doesn&apos;t exist, but the match is still on.</p><p><Link className="btn" href="/">Back to the live match</Link></p></main>;
}
