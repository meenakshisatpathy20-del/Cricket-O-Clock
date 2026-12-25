import type { Metadata } from 'next';
import { Finals } from '../../components/Finals.tsx';
export const metadata: Metadata = { title: 'Real finals, ball by ball', description: 'Replay 19 real T20 World Cup finals, men’s and women’s, one ball at a time.' };
export default function FinalsPage() { return <Finals />; }
