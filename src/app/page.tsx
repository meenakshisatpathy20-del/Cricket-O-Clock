import { MatchCentre } from '../components/MatchCentre.tsx';
import { earlyScore } from '../lib/early.ts';
export const dynamic = 'force-dynamic';
export default async function Home() { return <MatchCentre matchId="demo" early={await earlyScore('demo')} />; }
