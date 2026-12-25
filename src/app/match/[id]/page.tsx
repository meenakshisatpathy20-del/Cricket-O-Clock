import type { Metadata } from 'next';
import { MatchCentre } from '../../../components/MatchCentre.tsx';
import { earlyScore } from '../../../lib/early.ts';
export const metadata: Metadata = { title: 'Live match', alternates: { canonical: '/' } };
export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <MatchCentre matchId={id} early={await earlyScore(id)} />; }
