import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Delete, History, MoreVertical, Plus, Thermometer, Trash2, X } from 'lucide-react';
import {
  evaluateCalculatorExpression,
  formatExactBrazilian,
  parseDecimalInput,
  sumExact,
} from '../lib/calcMath';

interface CalcHistoryEntry {
  id: string;
  expression: string;
  result: string;
  createdAt: string;
}

interface QuickSumItem {
  id: string;
  label: string;
  value: string;
}

const HISTORY_STORAGE_KEY = 'capelli_calc_history_v1';

const PRESET_MODE_KEYS = {
  STANDARD: '123',
  FX: 'fx',
  CONVERTER: 'unit',
} as const;

type CalcMode = (typeof PRESET_MODE_KEYS)[keyof typeof PRESET_MODE_KEYS];

export function CalculatorView() {
  const [expression, setExpression] = useState<string>('');
  const [justEvaluated, setJustEvaluated] = useState<boolean>(false);
  const [mode, setMode] = useState<CalcMode>('123');
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const [history, setHistory] = useState<CalcHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
    } catch {
      return [];
    }
  });

  // Modo fx: Somatória rápida de itens com precisão exata
  const [sumItems, setSumItems] = useState<QuickSumItem[]>([]);
  const [newSumLabel, setNewSumLabel] = useState('');
  const [newSumValue, setNewSumValue] = useState('');

  // Modo unit/conversor do salão: comissão / parcelas / proporção
  const [convBase, setConvBase] = useState('200');
  const [convRate, setConvRate] = useState('30');

  const displayScrollRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 40)));
    } catch {
      // ignore storage quota
    }
  }, [history]);

  useEffect(() => {
    if (displayScrollRef.current) {
      displayScrollRef.current.scrollLeft = displayScrollRef.current.scrollWidth;
    }
  }, [expression]);

  useEffect(() => {
    function handleOutsideClick(ev: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      window.addEventListener('mousedown', handleOutsideClick);
      return () => window.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [menuOpen]);

  // Avaliação ao vivo sem erro para mostrar o resultado prévio enquanto digita
  const livePreview = useMemo(() => {
    const trimmed = expression.trim();
    if (!trimmed) return null;
    // Se terminar com operador binário, não exibe erro enquanto o usuário ainda está digitando
    const withoutTrailingOp = trimmed.replace(/[+\-×÷(]+$/, '');
    if (!withoutTrailingOp) return null;

    // Fecha parênteses abertos apenas para o preview
    let openCount = 0;
    let closeCount = 0;
    for (const ch of withoutTrailingOp) {
      if (ch === '(') openCount++;
      if (ch === ')') closeCount++;
    }
    const balanced =
      openCount > closeCount
        ? `${withoutTrailingOp}${')'.repeat(openCount - closeCount)}`
        : withoutTrailingOp;

    const res = evaluateCalculatorExpression(balanced);
    if (!res.ok) {
      return res.error === 'Divisão por zero' ? { ok: false as const, error: res.error } : null;
    }
    return { ok: true as const, formatted: res.formatted, rawString: res.rawString };
  }, [expression]);

  function isBinaryOp(ch: string) {
    return ch === '+' || ch === '−' || ch === '-' || ch === '×' || ch === '÷';
  }

  function appendDigit(digit: string) {
    setEvalError(null);
    if (justEvaluated) {
      setExpression(digit);
      setJustEvaluated(false);
      return;
    }
    setExpression((prev) => {
      if (prev === '0') return digit;
      return `${prev}${digit}`;
    });
  }

  function appendComma() {
    setEvalError(null);
    if (justEvaluated) {
      setExpression('0,');
      setJustEvaluated(false);
      return;
    }
    setExpression((prev) => {
      if (!prev) return '0,';
      const lastChar = prev.slice(-1);
      if (isBinaryOp(lastChar) || lastChar === '(') {
        return `${prev}0,`;
      }
      if (lastChar === ')' || lastChar === '%') {
        return `${prev}×0,`;
      }
      // Impede duas vírgulas no mesmo número
      const match = prev.match(/(\d+(?:,\d*)?)$/);
      if (match && match[1].includes(',')) {
        return prev;
      }
      return `${prev},`;
    });
  }

  function appendOperator(op: '+' | '−' | '×' | '÷') {
    setEvalError(null);
    setJustEvaluated(false);
    setExpression((prev) => {
      if (!prev) {
        return op === '−' ? '−' : '';
      }
      const last = prev.slice(-1);
      if (last === '(') {
        return op === '−' ? `${prev}−` : prev;
      }
      if (isBinaryOp(last)) {
        const beforeLast = prev.slice(-2, -1);
        if (last === '−' && (beforeLast === '' || beforeLast === '(')) {
          return prev;
        }
        return `${prev.slice(0, -1)}${op}`;
      }
      if (last === ',') {
        return `${prev}0${op}`;
      }
      return `${prev}${op}`;
    });
  }

  function appendPercent() {
    setEvalError(null);
    setJustEvaluated(false);
    setExpression((prev) => {
      if (!prev) return '';
      const last = prev.slice(-1);
      if (isBinaryOp(last) || last === '(' || last === ',') return prev;
      return `${prev}%`;
    });
  }

  function toggleParenthesis() {
    setEvalError(null);
    if (justEvaluated) {
      setExpression('(');
      setJustEvaluated(false);
      return;
    }
    setExpression((prev) => {
      let openCount = 0;
      let closeCount = 0;
      for (const ch of prev) {
        if (ch === '(') openCount++;
        if (ch === ')') closeCount++;
      }
      const last = prev.slice(-1);
      const canClose =
        openCount > closeCount &&
        last !== '' &&
        !isBinaryOp(last) &&
        last !== '(' &&
        last !== ',';
      if (canClose) return `${prev})`;
      return `${prev}(`;
    });
  }

  function handleBackspace() {
    setEvalError(null);
    if (justEvaluated) {
      setExpression('');
      setJustEvaluated(false);
      return;
    }
    setExpression((prev) => prev.slice(0, -1));
  }

  function handleClearAll() {
    setExpression('');
    setEvalError(null);
    setJustEvaluated(false);
  }

  function handleEquals() {
    const trimmed = expression.trim();
    if (!trimmed) return;

    const cleanTail = trimmed.replace(/[+\-−×÷(]+$/, '');
    if (!cleanTail) return;

    let openCount = 0;
    let closeCount = 0;
    for (const ch of cleanTail) {
      if (ch === '(') openCount++;
      if (ch === ')') closeCount++;
    }
    const balanced =
      openCount > closeCount
        ? `${cleanTail}${')'.repeat(openCount - closeCount)}`
        : cleanTail;

    const res = evaluateCalculatorExpression(balanced);
    if (!res.ok) {
      setEvalError(res.error);
      return;
    }

    setEvalError(null);
    setHistory((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        expression: balanced,
        result: res.rawString,
        createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      },
      ...prev.slice(0, 39),
    ]);
    setExpression(res.rawString);
    setJustEvaluated(true);
  }

  function applyQuickModifier(suffix: string) {
    setEvalError(null);
    setJustEvaluated(false);
    setExpression((prev) => {
      if (!prev) return '';
      const last = prev.slice(-1);
      if (isBinaryOp(last) || last === '(') return prev;
      return `(${prev})${suffix}`;
    });
  }

  function addQuickSumItem() {
    const val = parseDecimalInput(newSumValue);
    if (val <= 0 && !newSumValue.trim()) return;
    setSumItems((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label: newSumLabel.trim() || `Item ${prev.length + 1}`,
        value: newSumValue.trim() || '0',
      },
    ]);
    setNewSumLabel('');
    setNewSumValue('');
  }

  const quickSumTotal = useMemo(() => {
    return sumExact(sumItems.map((i) => i.value));
  }, [sumItems]);

  function sendQuickSumToDisplay() {
    if (sumItems.length === 0) return;
    const expr = sumItems
      .map((i) => String(parseDecimalInput(i.value)).replace('.', ','))
      .join('+');
    const totalStr = String(quickSumTotal).replace('.', ',');
    setHistory((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        expression: expr,
        result: totalStr,
        createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      },
      ...prev.slice(0, 39),
    ]);
    setExpression(totalStr);
    setJustEvaluated(true);
    setMode('123');
  }

  async function copyDisplayResult() {
    const toCopy = livePreview?.ok ? livePreview.rawString : expression || '0';
    try {
      await navigator.clipboard.writeText(toCopy);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
    setMenuOpen(false);
  }

  // Suporte ao teclado físico no computador (exceto quando digitando dentro de um input de texto)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === ',' || e.key === '.') {
        e.preventDefault();
        appendComma();
      } else if (e.key === '+') {
        e.preventDefault();
        appendOperator('+');
      } else if (e.key === '-') {
        e.preventDefault();
        appendOperator('−');
      } else if (e.key === '*' || e.key.toLowerCase() === 'x') {
        e.preventDefault();
        appendOperator('×');
      } else if (e.key === '/') {
        e.preventDefault();
        appendOperator('÷');
      } else if (e.key === '%') {
        e.preventDefault();
        appendPercent();
      } else if (e.key === '(' || e.key === ')') {
        e.preventDefault();
        toggleParenthesis();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClearAll();
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEquals();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const convBaseNum = parseDecimalInput(convBase);
  const convRateNum = parseDecimalInput(convRate);
  const commissionAmount = sumExact([Math.round(convBaseNum * (convRateNum / 100) * 100) / 100]);
  const parcelValue = convRateNum > 0 ? Math.round((convBaseNum / convRateNum) * 100) / 100 : 0;

  return (
    <div className="max-w-md mx-auto w-full">
      {/* Container principal seguindo fielmente a proporção e o layout da foto com cores CAPELLI */}
      <div className="relative bg-[#FAF9F6] dark:bg-[#0B0B0D] text-[#0B0B0D] dark:text-white rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden flex flex-col min-h-[640px] sm:min-h-[680px]">
        {/* Barra superior: Histórico à esquerda, Menu 3 pontos à direita */}
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            aria-label="Histórico de cálculos"
            title="Histórico de cálculos"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              historyOpen
                ? 'bg-[#F2E6CE] text-[#6B4E1B] dark:bg-[#241F15] dark:text-[#D6B87A]'
                : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/60 dark:hover:bg-neutral-800'
            }`}
          >
            <History className="w-5 h-5" />
          </button>

          {copiedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8A6728] dark:text-[#D6B87A]">
              <Check className="w-3.5 h-3.5" />
              Resultado copiado
            </span>
          )}

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Mais opções"
              className="w-10 h-10 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-11 w-52 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl py-1.5 z-30 text-sm">
                <button
                  type="button"
                  onClick={copyDisplayResult}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-[#A8843E]" />
                  <span>Copiar resultado</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHistory([]);
                    setMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 text-neutral-500" />
                  <span>Limpar histórico</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleClearAll();
                    setMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 text-red-600 dark:text-red-400 cursor-pointer"
                >
                  Zerar calculadora (AC)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Painel deslizante de Histórico */}
        {historyOpen && (
          <div className="mx-4 mb-2 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141418] p-3.5 max-h-56 overflow-y-auto space-y-2 z-20">
            <div className="flex items-center justify-between pb-1.5 border-b border-neutral-100 dark:border-neutral-800">
              <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                Histórico de somatórias
              </span>
              <div className="flex items-center gap-2">
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistory([])}
                    className="text-[11px] text-red-600 hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  aria-label="Fechar histórico"
                  className="text-neutral-400 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {history.length === 0 ? (
              <p className="text-xs text-neutral-500 py-4 text-center">
                Nenhum cálculo salvo ainda. Pressione = para registrar.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setExpression(item.result);
                      setJustEvaluated(true);
                      setHistoryOpen(false);
                    }}
                    className="w-full py-2 text-right hover:bg-neutral-50 dark:hover:bg-neutral-900 rounded px-1.5 transition-colors cursor-pointer"
                  >
                    <p className="text-xs text-neutral-500 font-mono-tabular truncate">{item.expression}</p>
                    <p className="text-sm font-semibold font-mono-tabular text-[#8A6728] dark:text-[#D6B87A]">
                      = {formatExactBrazilian(item.result)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Área do visor ampla e limpa (fiel à foto) */}
        <div className="flex-1 flex flex-col justify-end px-6 pt-4 pb-5 min-h-[150px]">
          <div
            ref={displayScrollRef}
            className="w-full overflow-x-auto text-right scrollbar-none"
          >
            <p className="font-mono-tabular text-4xl sm:text-5xl font-light tracking-tight whitespace-nowrap text-[#0B0B0D] dark:text-white leading-tight">
              {expression || '0'}
            </p>
          </div>

          <div className="mt-2 min-h-[32px] text-right">
            {evalError ? (
              <p className="text-sm font-medium text-red-600 dark:text-red-400">{evalError}</p>
            ) : livePreview && !livePreview.ok ? (
              <p className="text-sm font-medium text-red-600 dark:text-red-400">{livePreview.error}</p>
            ) : livePreview && livePreview.ok && !justEvaluated ? (
              <p className="font-mono-tabular text-2xl font-normal text-neutral-500 dark:text-neutral-400">
                {livePreview.formatted}
              </p>
            ) : null}
          </div>
        </div>

        {/* Barra inferior de modo (exatamente igual ao pill de 3 ícones da foto, adaptado para as cores CAPELLI) */}
        <div className="px-4 pb-3 flex items-center justify-between gap-2">
          <div
            className="inline-flex items-center p-1 rounded-full bg-[#ECE8DF] dark:bg-[#19191E]"
            role="tablist"
            aria-label="Modo da calculadora"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === '123'}
              onClick={() => setMode('123')}
              className={`h-9 min-w-[44px] px-3 rounded-full text-xs font-bold tracking-wider transition-colors cursor-pointer flex items-center justify-center ${
                mode === '123'
                  ? 'bg-[#16161B] text-[#F5EFE2] dark:bg-[#C5A059] dark:text-[#0B0B0D]'
                  : 'text-neutral-700 dark:text-neutral-300 hover:text-[#0B0B0D] dark:hover:text-white'
              }`}
              title="Teclado numérico"
            >
              123
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === 'fx'}
              onClick={() => setMode(mode === 'fx' ? '123' : 'fx')}
              className={`h-9 min-w-[44px] px-3 rounded-full text-sm italic font-serif font-semibold transition-colors cursor-pointer flex items-center justify-center ${
                mode === 'fx'
                  ? 'bg-[#16161B] text-[#F5EFE2] dark:bg-[#C5A059] dark:text-[#0B0B0D]'
                  : 'text-neutral-700 dark:text-neutral-300 hover:text-[#0B0B0D] dark:hover:text-white'
              }`}
              title="Somatória em lista e atalhos %"
            >
              ƒx
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === 'unit'}
              onClick={() => setMode(mode === 'unit' ? '123' : 'unit')}
              className={`h-9 min-w-[44px] px-3 rounded-full transition-colors cursor-pointer flex items-center justify-center ${
                mode === 'unit'
                  ? 'bg-[#16161B] text-[#F5EFE2] dark:bg-[#C5A059] dark:text-[#0B0B0D]'
                  : 'text-neutral-700 dark:text-neutral-300 hover:text-[#0B0B0D] dark:hover:text-white'
              }`}
              title="Comissão e divisão rápida"
            >
              <Thermometer className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Painel auxiliar do modo ƒx: Somatória em lista garantida sem erro + atalhos de % */}
        {mode === 'fx' && (
          <div className="mx-4 mb-3 p-3.5 rounded-2xl bg-white dark:bg-[#151519] border border-neutral-200 dark:border-neutral-800 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                ['+10%', '+10%'],
                ['+15%', '+15%'],
                ['−10%', '−10%'],
                ['÷ 2', '÷2'],
                ['÷ 3', '÷3'],
              ].map(([label, suffix]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => applyQuickModifier(suffix)}
                  className="px-2.5 py-1.5 rounded-full bg-[#F2E6CE] dark:bg-[#241F15] text-[#5C4114] dark:text-[#DFBE78] text-xs font-medium cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
              <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                Somatória rápida de itens
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newSumLabel}
                  onChange={(e) => setNewSumLabel(e.target.value)}
                  placeholder="Item (opcional)"
                  className="flex-1 h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-xs"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={newSumValue}
                  onChange={(e) => setNewSumValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addQuickSumItem();
                    }
                  }}
                  placeholder="Valor (ex: 45,50)"
                  className="w-28 h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-xs font-mono-tabular"
                />
                <button
                  type="button"
                  onClick={addQuickSumItem}
                  aria-label="Adicionar valor"
                  className="h-9 px-3 rounded-lg bg-[#0B0B0D] dark:bg-[#C5A059] text-white dark:text-[#0B0B0D] text-xs font-medium cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {sumItems.length > 0 && (
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {sumItems.map((it) => (
                    <div key={it.id} className="flex items-center justify-between text-xs px-1">
                      <span className="truncate text-neutral-600 dark:text-neutral-300">{it.label}</span>
                      <div className="flex items-center gap-2 font-mono-tabular">
                        <span>{formatExactBrazilian(String(parseDecimalInput(it.value)))}</span>
                        <button
                          type="button"
                          onClick={() => setSumItems((prev) => prev.filter((x) => x.id !== it.id))}
                          className="text-red-500 hover:underline cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between pt-1.5 border-t border-neutral-100 dark:border-neutral-800">
                <span className="text-xs font-semibold font-mono-tabular">
                  Total: {formatExactBrazilian(String(quickSumTotal))}
                </span>
                <div className="flex gap-2">
                  {sumItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSumItems([])}
                      className="text-xs text-neutral-500 hover:underline cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={sumItems.length === 0}
                    onClick={sendQuickSumToDisplay}
                    className="px-2.5 py-1 rounded-md bg-[#C5A059] text-[#0B0B0D] text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Enviar ao visor
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Painel auxiliar do modo unit: Comissão % e Parcelamento */}
        {mode === 'unit' && (
          <div className="mx-4 mb-3 p-3.5 rounded-2xl bg-white dark:bg-[#151519] border border-neutral-200 dark:border-neutral-800 space-y-2.5 text-xs">
            <p className="font-semibold text-neutral-700 dark:text-neutral-200">
              Cálculo rápido de porcentagem e parcelas
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-neutral-500 mb-1">Valor base (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={convBase}
                  onChange={(e) => setConvBase(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-500 mb-1">Taxa (%) ou Parcelas</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={convRate}
                  onChange={(e) => setConvRate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 font-mono-tabular"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="font-mono-tabular">
                {convRateNum}% = <strong>{formatExactBrazilian(String(commissionAmount))}</strong> · ÷{convRateNum || 1} ={' '}
                <strong>{formatExactBrazilian(String(parcelValue))}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setExpression(String(commissionAmount).replace('.', ','));
                  setJustEvaluated(true);
                  setMode('123');
                }}
                className="px-2.5 py-1 rounded-md bg-[#C5A059] text-[#0B0B0D] font-semibold cursor-pointer"
              >
                Usar %
              </button>
            </div>
          </div>
        )}

        {/* Grade 5×4 idêntica à da foto enviada, mudando apenas as cores para a paleta CAPELLI */}
        <div className="px-3.5 pb-4 pt-1 grid grid-cols-4 gap-2.5 sm:gap-3">
          {/* Linha 1: AC, (), %, ÷ */}
          <button
            type="button"
            onClick={handleClearAll}
            className="h-16 sm:h-[68px] rounded-full bg-[#16161B] hover:bg-[#23232B] text-[#F5EFE2] dark:bg-[#2A251B] dark:hover:bg-[#383123] dark:text-[#E8CF96] text-xl sm:text-2xl font-medium transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            AC
          </button>
          <button
            type="button"
            onClick={toggleParenthesis}
            className="h-16 sm:h-[68px] rounded-full bg-[#F2E6CE] hover:bg-[#EADAB9] text-[#5C4114] dark:bg-[#241F15] dark:hover:bg-[#312A1C] dark:text-[#DFBE78] text-xl sm:text-2xl font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            ( )
          </button>
          <button
            type="button"
            onClick={appendPercent}
            className="h-16 sm:h-[68px] rounded-full bg-[#F2E6CE] hover:bg-[#EADAB9] text-[#5C4114] dark:bg-[#241F15] dark:hover:bg-[#312A1C] dark:text-[#DFBE78] text-xl sm:text-2xl font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            %
          </button>
          <button
            type="button"
            onClick={() => appendOperator('÷')}
            className="h-16 sm:h-[68px] rounded-full bg-[#F2E6CE] hover:bg-[#EADAB9] text-[#5C4114] dark:bg-[#241F15] dark:hover:bg-[#312A1C] dark:text-[#DFBE78] text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            ÷
          </button>

          {/* Linha 2: 7, 8, 9, × */}
          {(['7', '8', '9'] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => appendDigit(n)}
              className="h-16 sm:h-[68px] rounded-full bg-[#EFECE6] hover:bg-[#E5E0D6] text-[#0B0B0D] dark:bg-[#1B1B20] dark:hover:bg-[#25252C] dark:text-white text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendOperator('×')}
            className="h-16 sm:h-[68px] rounded-full bg-[#F2E6CE] hover:bg-[#EADAB9] text-[#5C4114] dark:bg-[#241F15] dark:hover:bg-[#312A1C] dark:text-[#DFBE78] text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            ×
          </button>

          {/* Linha 3: 4, 5, 6, − */}
          {(['4', '5', '6'] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => appendDigit(n)}
              className="h-16 sm:h-[68px] rounded-full bg-[#EFECE6] hover:bg-[#E5E0D6] text-[#0B0B0D] dark:bg-[#1B1B20] dark:hover:bg-[#25252C] dark:text-white text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendOperator('−')}
            className="h-16 sm:h-[68px] rounded-full bg-[#F2E6CE] hover:bg-[#EADAB9] text-[#5C4114] dark:bg-[#241F15] dark:hover:bg-[#312A1C] dark:text-[#DFBE78] text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            −
          </button>

          {/* Linha 4: 1, 2, 3, + */}
          {(['1', '2', '3'] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => appendDigit(n)}
              className="h-16 sm:h-[68px] rounded-full bg-[#EFECE6] hover:bg-[#E5E0D6] text-[#0B0B0D] dark:bg-[#1B1B20] dark:hover:bg-[#25252C] dark:text-white text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendOperator('+')}
            className="h-16 sm:h-[68px] rounded-full bg-[#F2E6CE] hover:bg-[#EADAB9] text-[#5C4114] dark:bg-[#241F15] dark:hover:bg-[#312A1C] dark:text-[#DFBE78] text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            +
          </button>

          {/* Linha 5: 0, ,, ⌫, = */}
          <button
            type="button"
            onClick={() => appendDigit('0')}
            className="h-16 sm:h-[68px] rounded-full bg-[#EFECE6] hover:bg-[#E5E0D6] text-[#0B0B0D] dark:bg-[#1B1B20] dark:hover:bg-[#25252C] dark:text-white text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            0
          </button>
          <button
            type="button"
            onClick={appendComma}
            className="h-16 sm:h-[68px] rounded-full bg-[#EFECE6] hover:bg-[#E5E0D6] text-[#0B0B0D] dark:bg-[#1B1B20] dark:hover:bg-[#25252C] dark:text-white text-2xl sm:text-[26px] font-normal transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            ,
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Apagar último dígito"
            className="h-16 sm:h-[68px] rounded-full bg-[#EFECE6] hover:bg-[#E5E0D6] text-[#0B0B0D] dark:bg-[#1B1B20] dark:hover:bg-[#25252C] dark:text-white transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            <Delete className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={handleEquals}
            className="h-16 sm:h-[68px] rounded-full bg-[#8A6728] hover:bg-[#755620] text-white dark:bg-[#C5A059] dark:hover:bg-[#D6B87A] dark:text-[#0B0B0D] text-2xl sm:text-[28px] font-medium transition-transform active:scale-95 cursor-pointer flex items-center justify-center select-none"
          >
            =
          </button>
        </div>
      </div>
    </div>
  );
}
