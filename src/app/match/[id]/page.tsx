import type { Metadata } from 'next';
import { MatchCentre } from '../../../components/MatchCentre.tsx';
export const metadata: Metadata = { title: 'Live match', alternates: { canonical: '/' } };
export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) { return <MatchCentre matchId={(await params).id} />; }
