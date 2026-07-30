export type DateUnit = 'days' | 'months';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function offsetDate(base: Date, amount: number, unit: DateUnit): Date {
  const d = new Date(base.getTime());
  if (unit === 'days') d.setDate(d.getDate() + amount);
  else d.setMonth(d.getMonth() + amount);
  return d;
}

/** Format with tokens: YYYY YY MMMM MMM MM M DD D HH mm */
export function formatDate(d: Date, format: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const tokens: Record<string, string> = {
    YYYY: String(d.getFullYear()),
    YY: pad(d.getFullYear() % 100),
    MMMM: MONTHS[d.getMonth()],
    MMM: MONTHS[d.getMonth()].slice(0, 3),
    MM: pad(d.getMonth() + 1),
    M: String(d.getMonth() + 1),
    DD: pad(d.getDate()),
    D: String(d.getDate()),
    HH: pad(d.getHours()),
    mm: pad(d.getMinutes()),
  };
  return format.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|HH|mm/g, (t) => tokens[t] ?? t);
}
