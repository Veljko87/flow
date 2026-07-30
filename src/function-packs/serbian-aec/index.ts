import type { FunctionPack } from '../registry';

/**
 * Serbian AEC pack — ported from the production Google Apps Script system.
 * Formats architecture/construction values with correct Serbian grammar.
 */

/**
 * Serbian plural selection: 1 (and 21, 31… but not 11) → singular,
 * 2–4 (not 12–14) → paucal, everything else → plural.
 */
export function SERBIAN_PLURAL(
  count: number,
  singular: string,
  paucal: string,
  plural: string,
): string {
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} ${singular}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} ${paucal}`;
  return `${count} ${plural}`;
}

type SpratToken = { count?: number; text: string };

const FIXED_TOKENS: Record<string, string> = {
  'су': 'сутерен',
  'п': 'приземље',
  'пс': 'повучени спрат',
  'пк': 'поткровље',
  'т': 'таван',
  'м': 'мансарда',
};

function parseToken(raw: string): SpratToken | null {
  const token = raw.trim();
  if (token === '') return null;
  const lower = token.toLowerCase();

  // nПо / По — basement levels
  const basement = /^(\d*)\s*по$/u.exec(lower);
  if (basement) {
    const n = basement[1] === '' ? 1 : Number(basement[1]);
    return n === 1
      ? { text: 'подрум' }
      : { count: n, text: SERBIAN_PLURAL(n, 'подрум', 'подрума', 'подрума') };
  }

  // bare integer — floor count
  if (/^\d+$/.test(lower)) {
    const n = Number(lower);
    return { count: n, text: SERBIAN_PLURAL(n, 'спрат', 'спрата', 'спратова') };
  }

  const fixed = FIXED_TOKENS[lower];
  if (fixed !== undefined) return { text: fixed };

  // unknown token — keep it visible rather than dropping it silently
  return { text: token };
}

/**
 * PARSE_SPRATNOST("2По+Су+П+5+Пс") →
 * "2 подрума, сутерен, приземље, 5 спратова и повучени спрат"
 *
 * Tokens: По/nПо (подрум), Су (сутерен), П (приземље), integers (спратови),
 * Пс (повучени спрат), Т (таван), М (мансарда), Пк (поткровље).
 */
export function PARSE_SPRATNOST(spratnost: string): string {
  const parts = String(spratnost)
    .split('+')
    .map(parseToken)
    .filter((t): t is SpratToken => t !== null)
    .map((t) => t.text);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} и ${parts[parts.length - 1]}`;
}

/**
 * CALCULATE_PM(24, 5) → "24 × 5% = 1.20 - усвојено 2 ПМ"
 * Parking-space requirement: raw value shown to 2 decimals, adopted count ceiled.
 */
export function CALCULATE_PM(broj: number, procenat: number): string {
  const raw = (Number(broj) * Number(procenat)) / 100;
  const adopted = Math.ceil(raw);
  return `${broj} × ${procenat}% = ${raw.toFixed(2)} - усвојено ${adopted} ПМ`;
}

const serbianAecPack: FunctionPack = {
  id: 'serbian-aec',
  name: 'Serbian AEC',
  description:
    'Serbian architecture/construction formatters: спратност parsing, plural forms, parking (ПМ) calculation.',
  functions: {
    PARSE_SPRATNOST: PARSE_SPRATNOST as (...args: never[]) => string,
    SERBIAN_PLURAL: SERBIAN_PLURAL as (...args: never[]) => string,
    CALCULATE_PM: CALCULATE_PM as (...args: never[]) => string,
  },
};

export default serbianAecPack;
