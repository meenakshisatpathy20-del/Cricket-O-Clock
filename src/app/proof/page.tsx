import type { Metadata } from 'next';
import { Proof } from '../../components/Proof.tsx';
export const metadata: Metadata = { title: 'Don’t trust us. Test us.', description: 'Run a live 50-fan test and rebuild the scorecard in your own browser.' };
export default function ProofPage() { return <Proof />; }
