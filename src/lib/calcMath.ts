/**
 * Motor matemático decimal exato para evitar erros de ponto flutuante (IEEE-754)
 * e tratar corretamente vírgulas (,) e pontos (.) no padrão brasileiro.
 */

interface ExactDecimal {
  coeff: bigint;
  scale: number;
}

const MAX_DIV_SCALE = 10;

function pow10(n: number): bigint {
  return 10n ** BigInt(n);
}

function normalizeDecimal(d: ExactDecimal): ExactDecimal {
  if (d.coeff === 0n) return { coeff: 0n, scale: 0 };
  let coeff = d.coeff;
  let scale = d.scale;
  while (scale > 0 && coeff % 10n === 0n) {
    coeff /= 10n;
    scale -= 1;
  }
  return { coeff, scale };
}

function alignScales(a: ExactDecimal, b: ExactDecimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  const ca = a.coeff * pow10(scale - a.scale);
  const cb = b.coeff * pow10(scale - b.scale);
  return [ca, cb, scale];
}

function addDec(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const [ca, cb, scale] = alignScales(a, b);
  return normalizeDecimal({ coeff: ca + cb, scale });
}

function subDec(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const [ca, cb, scale] = alignScales(a, b);
  return normalizeDecimal({ coeff: ca - cb, scale });
}

function mulDec(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  return normalizeDecimal({
    coeff: a.coeff * b.coeff,
    scale: a.scale + b.scale,
  });
}

function divDec(a: ExactDecimal, b: ExactDecimal): ExactDecimal | null {
  if (b.coeff === 0n) return null;
  const negative = (a.coeff < 0n) !== (b.coeff < 0n);
  const absA = a.coeff < 0n ? -a.coeff : a.coeff;
  const absB = b.coeff < 0n ? -b.coeff : b.coeff;

  const targetScale = MAX_DIV_SCALE;
  const shift = targetScale + b.scale - a.scale;

  let num = absA;
  let den = absB;
  if (shift >= 0) {
    num *= pow10(shift);
  } else {
    den *= pow10(-shift);
  }

  // Arredondamento half-up na última casa
  const quotient = num / den;
  const remainder = num % den;
  const rounded = remainder * 2n >= den ? quotient + 1n : quotient;

  return normalizeDecimal({
    coeff: negative && rounded !== 0n ? -rounded : rounded,
    scale: targetScale,
  });
}

function fromPlainString(raw: string): ExactDecimal | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  const m = cleaned.match(/^([+-])?(\d+)(?:[.,](\d+))?$/);
  if (!m) return null;
  const sign = m[1] === '-' ? -1n : 1n;
  const intPart = m[2];
  const fracPart = m[3] || '';
  const coeff = BigInt(intPart + fracPart) * sign;
  return normalizeDecimal({ coeff, scale: fracPart.length });
}

function decToNumber(d: ExactDecimal): number {
  return Number(decToString(d, false));
}

export function decToString(d: ExactDecimal, brazilianComma = true): string {
  const norm = normalizeDecimal(d);
  if (norm.coeff === 0n) return '0';
  const neg = norm.coeff < 0n;
  const digits = (neg ? -norm.coeff : norm.coeff).toString();
  let out: string;
  if (norm.scale === 0) {
    out = digits;
  } else if (digits.length <= norm.scale) {
    out = `0.${'0'.repeat(norm.scale - digits.length)}${digits}`;
  } else {
    const split = digits.length - norm.scale;
    out = `${digits.slice(0, split)}.${digits.slice(split)}`;
  }
  const signed = neg ? `-${out}` : out;
  return brazilianComma ? signed.replace('.', ',') : signed;
}

/**
 * Converte texto numérico brasileiro ("1.250,50", "120,50", "120.50") ou número
 * para number exato até a precisão digitada, nunca retornando NaN.
 */
export function parseDecimalInput(input: string | number | null | undefined): number {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : 0;
  }
  if (typeof input !== 'string') return 0;
  const s = input.trim().replace(/[^\d.,+-]/g, '');
  if (!s || s === '-' || s === '+') return 0;

  // Se houver vírgula e ponto: decide qual é o separador decimal pelo último símbolo
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let normalized = s;

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Formato BR: 1.250,50
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato US: 1,250.50
      normalized = s.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    // Apenas vírgula(s): assume vírgula decimal se tiver <= 2 ou se for única
    const parts = s.split(',');
    if (parts.length === 2) {
      normalized = `${parts[0]}.${parts[1]}`;
    } else {
      normalized = s.replace(/,/g, '');
    }
  }

  const parsed = fromPlainString(normalized);
  if (!parsed) {
    const fallback = Number(normalized);
    return Number.isFinite(fallback) ? fallback : 0;
  }
  return decToNumber(parsed);
}

/**
 * Soma exata em centavos/decimais de base 10 para evitar desvios como 0.1 + 0.2 = 0.30000000000000004.
 */
export function sumExact(values: Array<number | string | null | undefined>): number {
  let acc: ExactDecimal = { coeff: 0n, scale: 0 };
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    const str =
      typeof v === 'number'
        ? Number.isFinite(v)
          ? v.toFixed(6).replace(/\.?0+$/, '') || '0'
          : '0'
        : String(parseDecimalInput(v));
    const d = fromPlainString(str);
    if (d) acc = addDec(acc, d);
  }
  return decToNumber(acc);
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatExactBrazilian(rawNumStr: string): string {
  const clean = rawNumStr.replace('.', ',');
  const neg = clean.startsWith('-');
  const unsigned = neg ? clean.slice(1) : clean;
  const [intPart, fracPart] = unsigned.split(',');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${grouped}${fracPart !== undefined ? `,${fracPart}` : ''}`;
}

// ==========================================
// Parser de expressões matemáticas da Calculadora
// ==========================================

type Token =
  | { type: 'num'; value: ExactDecimal }
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'percent' };

function tokenize(expr: string): Token[] | null {
  const s = expr
    .replace(/\s+/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/,/g, '.');

  if (!s) return [];

  const tokens: Token[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (i < s.length && ((s[i] >= '0' && s[i] <= '9') || s[i] === '.')) {
        if (s[i] === '.') {
          dotCount++;
          if (dotCount > 1) return null;
        }
        numStr += s[i];
        i++;
      }
      if (numStr === '.') numStr = '0';
      if (numStr.startsWith('.')) numStr = `0${numStr}`;
      if (numStr.endsWith('.')) numStr = numStr.slice(0, -1);
      const dec = fromPlainString(numStr);
      if (!dec) return null;
      tokens.push({ type: 'num', value: dec });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === '%') {
      tokens.push({ type: 'percent' });
      i++;
      continue;
    }

    return null;
  }

  // Insere multiplicação implícita: `2(` -> `2*(`, `)2` -> `)*2`, `)(` -> `)*(`, `%2` -> `%*2`, `%(` -> `%*(`
  const normalized: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const curr = tokens[idx];
    const prev = normalized[normalized.length - 1];
    if (prev) {
      const prevNeedsMul =
        prev.type === 'num' ||
        (prev.type === 'paren' && prev.value === ')') ||
        prev.type === 'percent';
      const currStartsGroup =
        (curr.type === 'paren' && curr.value === '(') ||
        (curr.type === 'num' && prev.type !== 'num');
      if (prevNeedsMul && currStartsGroup) {
        normalized.push({ type: 'op', value: '*' });
      }
    }
    normalized.push(curr);
  }

  return normalized;
}

const HUNDRED: ExactDecimal = { coeff: 100n, scale: 0 };

type EvalTerm = { value: ExactDecimal; isPercent: boolean };

export type CalcEvalResult =
  | { ok: true; rawString: string; formatted: string; numeric: number }
  | { ok: false; error: string };

export function evaluateCalculatorExpression(expr: string): CalcEvalResult {
  const tokens = tokenize(expr);
  if (tokens === null) {
    return { ok: false, error: 'Expressão inválida' };
  }
  if (tokens.length === 0) {
    return { ok: true, rawString: '0', formatted: '0', numeric: 0 };
  }

  let pos = 0;
  let divByZero = false;

  function peek(): Token | undefined {
    return tokens![pos];
  }

  function consume(): Token {
    return tokens![pos++];
  }

  function parseExpression(): ExactDecimal | null {
    let left = parseTerm();
    if (!left) return null;

    while (true) {
      const t = peek();
      if (!t || t.type !== 'op' || (t.value !== '+' && t.value !== '-')) break;
      consume();
      const rightTerm = parseTermWithFlag();
      if (!rightTerm) return null;

      let rhs = rightTerm.value;
      if (rightTerm.isPercent) {
        // Ex.: 200 + 10% = 200 + (200 * 10 / 100) = 220
        const ratio = divDec(rhs, HUNDRED);
        if (!ratio) return null;
        rhs = mulDec(left, ratio);
      }

      left = t.value === '+' ? addDec(left, rhs) : subDec(left, rhs);
    }

    return left;
  }

  function parseTerm(): ExactDecimal | null {
    const res = parseTermWithFlag();
    return res ? res.value : null;
  }

  function parseTermWithFlag(): EvalTerm | null {
    const first = parseFactor();
    if (!first) return null;

    let acc = first.value;
    let termIsPercent = first.isPercent;

    // Se o fator inicial veio com % isolado e não há * ou / depois, converte para valor/100 quando necessário no nível acima,
    // mas aqui se for seguido por * ou /, converte logo para decimal (val / 100).
    let hasMulDiv = false;

    while (true) {
      const t = peek();
      if (!t || t.type !== 'op' || (t.value !== '*' && t.value !== '/')) break;
      if (!hasMulDiv && termIsPercent) {
        const d = divDec(acc, HUNDRED);
        if (!d) return null;
        acc = d;
        termIsPercent = false;
      }
      hasMulDiv = true;
      consume();
      const next = parseFactor();
      if (!next) return null;
      let rhs = next.value;
      if (next.isPercent) {
        const d = divDec(rhs, HUNDRED);
        if (!d) return null;
        rhs = d;
      }
      if (t.value === '*') {
        acc = mulDec(acc, rhs);
      } else {
        const q = divDec(acc, rhs);
        if (!q) {
          divByZero = true;
          return null;
        }
        acc = q;
      }
    }

    if (hasMulDiv) {
      return { value: acc, isPercent: false };
    }
    return { value: acc, isPercent: termIsPercent };
  }

  function parseFactor(): EvalTerm | null {
    const t = peek();
    if (!t) return null;

    if (t.type === 'op' && (t.value === '+' || t.value === '-')) {
      consume();
      const inner = parseFactor();
      if (!inner) return null;
      return {
        value: t.value === '-' ? { coeff: -inner.value.coeff, scale: inner.value.scale } : inner.value,
        isPercent: inner.isPercent,
      };
    }

    let base: ExactDecimal | null = null;

    if (t.type === 'num') {
      consume();
      base = t.value;
    } else if (t.type === 'paren' && t.value === '(') {
      consume();
      const inside = parseExpression();
      if (!inside) return null;
      const close = peek();
      if (close && close.type === 'paren' && close.value === ')') {
        consume();
      }
      base = inside;
    } else {
      return null;
    }

    let isPercent = false;
    while (peek()?.type === 'percent') {
      consume();
      if (!isPercent) {
        isPercent = true;
      } else {
        // Múltiplos % encadeados (raro, ex: 50%%)
        const d = divDec(base, HUNDRED);
        if (!d) return null;
        base = d;
      }
    }

    return { value: base, isPercent };
  }

  const root = parseExpression();
  if (divByZero) {
    return { ok: false, error: 'Divisão por zero' };
  }
  if (!root || pos !== tokens.length) {
    // Se terminou por causa de operador pendente no final, avisa sem quebrar
    return { ok: false, error: 'Expressão incompleta' };
  }

  // Se toda a expressão for apenas `50%`, converte para `0,5` no resultado final
  let finalValue = root;
  if (tokens.length === 2 && tokens[0].type === 'num' && tokens[1].type === 'percent') {
    const d = divDec(root, HUNDRED);
    if (d) finalValue = d;
  } else if (
    tokens.length >= 2 &&
    tokens[tokens.length - 1].type === 'percent' &&
    !tokens.some((tk) => tk.type === 'op' && (tk.value === '+' || tk.value === '-'))
  ) {
    // ex: (-50)%
    const hasOnlySignAndParens = tokens.every(
      (tk) => tk.type !== 'op' || tk.value === '-' || tk.value === '+'
    );
    if (hasOnlySignAndParens) {
      const d = divDec(root, HUNDRED);
      if (d) finalValue = d;
    }
  }

  const rawString = decToString(finalValue, true);
  return {
    ok: true,
    rawString,
    formatted: formatExactBrazilian(rawString),
    numeric: decToNumber(finalValue),
  };
}
