import { useCallback, useEffect, useState } from "react";

export type RestartFlowDecision = "resume" | "restart" | "dismiss";

/** A resumable flow snapshot with an epoch-millisecond update timestamp. */
export interface FlowState {
  flowId: string;
  currentStepId: string;
  label?: string;
  updatedAt: number;
}

const STORAGE_PREFIX = "stellarcade:restart-flow:";
const DEFAULT_MAX_AGE_MS = 30 * 60 * 1000;
const defaultNow = (): number => Date.now();

const safeStorage = (): Storage | null => {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const readFlow = (flowId: string, currentTime: number): FlowState | null => {
  const storage = safeStorage();
  if (!storage) return null;

  const key = `${STORAGE_PREFIX}${flowId}`;
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearFlow(flowId);
    return null;
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    clearFlow(flowId);
    return null;
  }

  const candidate = parsed as Partial<FlowState>;
  if (
    candidate.flowId !== flowId ||
    typeof candidate.currentStepId !== "string" ||
    candidate.currentStepId.trim().length === 0 ||
    typeof candidate.updatedAt !== "number" ||
    !Number.isFinite(candidate.updatedAt) ||
    candidate.updatedAt < 0 ||
    candidate.updatedAt > currentTime ||
    (candidate.label !== undefined && typeof candidate.label !== "string")
  ) {
    clearFlow(flowId);
    return null;
  }

  return candidate as FlowState;
};

const writeFlow = (state: FlowState): void => {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(`${STORAGE_PREFIX}${state.flowId}`, JSON.stringify(state));
  } catch {
    // ignore
  }
};

const clearFlow = (flowId: string): void => {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${STORAGE_PREFIX}${flowId}`);
  } catch {
    // ignore
  }
};

export interface UseRestartFlowOptions {
  /** Stable identifier used to key and verify the stored flow. */
  flowId: string;
  /** Stable clock callback in epoch milliseconds; it must return a finite non-negative value. */
  now?: () => number;
  /** Maximum accepted progress age in milliseconds; must be finite and non-negative. */
  maxAgeMs?: number;
}

export interface UseRestartFlowReturn {
  persistedState: FlowState | null;
  showRestartPrompt: boolean;
  recordProgress: (currentStepId: string, label?: string) => void;
  clear: () => void;
  resolve: (decision: RestartFlowDecision) => void;
}

/**
 * Restores matching, unexpired session progress. Malformed, mismatched,
 * future-dated, or expired records are discarded; invalid clock/age options
 * and unavailable session storage result in no resumable state.
 */
export function useRestartFlow(
  options: UseRestartFlowOptions
): UseRestartFlowReturn {
  const { flowId, now = defaultNow, maxAgeMs = DEFAULT_MAX_AGE_MS } =
    options;

  const [persistedState, setPersistedState] = useState<FlowState | null>(null);
  const [resolved, setResolved] = useState(false);

  useEffect(() => {
    if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
      setPersistedState(null);
      setResolved(false);
      return;
    }

    const currentTime = now();
    if (!Number.isFinite(currentTime) || currentTime < 0) {
      setPersistedState(null);
      setResolved(false);
      return;
    }

    const stored = readFlow(flowId, currentTime);
    if (!stored) {
      setPersistedState(null);
      return;
    }
    if (currentTime - stored.updatedAt > maxAgeMs) {
      clearFlow(flowId);
      setPersistedState(null);
      return;
    }
    setPersistedState(stored);
    setResolved(false);
  }, [flowId, maxAgeMs, now]);

  const recordProgress = useCallback(
    (currentStepId: string, label?: string) => {
      const next: FlowState = {
        flowId,
        currentStepId,
        label,
        updatedAt: now(),
      };
      writeFlow(next);
      setPersistedState(next);
    },
    [flowId, now]
  );

  const clear = useCallback(() => {
    clearFlow(flowId);
    setPersistedState(null);
    setResolved(true);
  }, [flowId]);

  const resolve = useCallback(
    (decision: RestartFlowDecision) => {
      if (decision === "restart" || decision === "dismiss") {
        clearFlow(flowId);
        setPersistedState(null);
      }
      setResolved(true);
    },
    [flowId]
  );

  return {
    persistedState,
    showRestartPrompt: persistedState !== null && !resolved,
    recordProgress,
    clear,
    resolve,
  };
}

export default useRestartFlow;
