import Link from 'next/link';
export function Brand() {
  return (
    <Link href="/" className="mr-auto flex items-center gap-2 whitespace-nowrap font-hand text-[18px] leading-none min-[420px]:text-[21px] min-h-11 pr-1">
      <svg viewBox="0 0 40 40" width="30" height="30" aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#b91c33" stroke="var(--text)" strokeWidth="2.5" />
        <path d="M10 7q7 13 0 26M30 7q-7 13 0 26" stroke="#fff" strokeWidth="1.6" strokeDasharray="2.5 2.5" fill="none" />
        <path d="M20 21V9" stroke="#e5b567" strokeWidth="5" strokeLinecap="round" /><path d="M20 21l7 5" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="pt-1 max-[419px]:w-16 max-[419px]:whitespace-normal">Cricket O’Clock</span>
    </Link>
  );
}
export const Flag = ({ code, label }: { code: string; label: string }) => <span className="flag" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} style={{ backgroundImage: `url(/flags/${code}.svg)` }} />;
