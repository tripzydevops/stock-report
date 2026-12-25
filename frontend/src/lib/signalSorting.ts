export interface SortableSignal {
  date?: string | null;
  confidence?: number | string | null;
  aiConvictionScore?: number | string | null;
  symbol?: string | null;
  strategy?: string | null;
}

export function normalizeSignalConfidence(sig: SortableSignal): number {
  const raw = sig.aiConvictionScore ?? sig.confidence ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Deterministic comparator:
 * 1. date DESC (YYYY-MM-DD)
 * 2. confidence DESC (numeric)
 * 3. symbol ASC (case-insensitive)
 * 4. strategy ASC (case-insensitive)
 */
export function compareTradeSignals(a: SortableSignal, b: SortableSignal): number {
  const dateA = String(a.date || '').slice(0, 10);
  const dateB = String(b.date || '').slice(0, 10);
  if (dateA !== dateB) return dateB.localeCompare(dateA);

  const confA = normalizeSignalConfidence(a);
  const confB = normalizeSignalConfidence(b);
  if (confA !== confB) return confB - confA;

  const symA = String(a.symbol || '').trim().toUpperCase();
  const symB = String(b.symbol || '').trim().toUpperCase();
  if (symA !== symB) return symA.localeCompare(symB);

  const stratA = String(a.strategy || '').trim().toUpperCase();
  const stratB = String(b.strategy || '').trim().toUpperCase();
  return stratA.localeCompare(stratB);
}

export function sortTradeSignals<T extends SortableSignal>(signals: readonly T[]): T[] {
  return [...signals].sort(compareTradeSignals);
}

export interface CachedSignalsEnvelope<T> {
  cachedAt: number;
  cachedDate: string;
  signals: T[];
}

export function buildCachedSignalsEnvelope<T>(
  signals: T[],
  now: Date = new Date()
): CachedSignalsEnvelope<T> {
  return {
    cachedAt: now.getTime(),
    cachedDate: now.toLocaleDateString('en-CA'),
    signals,
  };
}

/**
 * Only hydrates cached signals if they belong to the current local calendar date
 * AND are within maxAgeMs (default 2 hours). Legacy raw arrays without metadata
 * are treated as stale and ignored so previous-day signals never flash on mount.
 */
export function parseFreshCachedSignals<T extends SortableSignal>(
  rawJson: string | null,
  now: Date = new Date(),
  maxAgeMs: number = 2 * 60 * 60 * 1000
): T[] | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const { cachedAt, cachedDate, signals } = parsed as Partial<CachedSignalsEnvelope<T>>;
    if (typeof cachedAt !== 'number' || !Number.isFinite(cachedAt)) return null;
    if (typeof cachedDate !== 'string' || !cachedDate) return null;
    if (!Array.isArray(signals) || signals.length === 0) return null;

    const todayIso = now.toLocaleDateString('en-CA');
    if (cachedDate !== todayIso) return null;
    if (now.getTime() - cachedAt > maxAgeMs) return null;

    return sortTradeSignals(signals);
  } catch {
    return null;
  }
}
