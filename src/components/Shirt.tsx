import { parseShirt } from '../shared/shirt.ts';
import { TEAMS } from '../shared/teams.ts';

/** Decoration only: the fan's name is always written beside it. */
export function Shirt({ shirt, size = 26 }: { shirt: string | null | undefined; size?: number }) {
  const s = parseShirt(shirt), [a, b, c] = s ? TEAMS[s.team].stripes : ['var(--raised)', 'var(--raised)', 'var(--raised)'];
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className="inline-block flex-none align-middle" aria-hidden="true">
      <path d="M13 5 3 11l4 9 4-2v18h18V18l4 2 4-9-10-6q-7 6-14 0z" fill={a} stroke="var(--text)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M11.9 29h16.2v2.6H11.9z" fill={b} /><path d="M11.9 31.6h16.2v3H11.9z" fill={c} />
      {s && <text x="20" y="25.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" stroke="#111" strokeWidth="2.6" paintOrder="stroke" style={{ fontFamily: 'inherit' }}>{s.number}</text>}
    </svg>
  );
}
