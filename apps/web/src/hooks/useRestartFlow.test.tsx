// @vitest-environment happy-dom

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useRestartFlow, type FlowState } from "./useRestartFlow";

const FLOW_ID = "checkout";
const STORAGE_KEY = `stellarcade:restart-flow:${FLOW_ID}`;
const CURRENT_TIME = 100_000;
const MAX_AGE_MS = 30_000;
const fixedNow = (): number => CURRENT_TIME;

const storedProgress = (overrides: Partial<FlowState> = {}): FlowState => ({
  flowId: FLOW_ID,
  currentStepId: "payment",
  updatedAt: CURRENT_TIME - MAX_AGE_MS,
  ...overrides,
});

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("useRestartFlow stored progress validation", () => {
  it("restores progress exactly at the configured age boundary", () => {
    const progress = storedProgress();
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(progress));

    const { result } = renderHook(() =>
      useRestartFlow({
        flowId: FLOW_ID,
        now: fixedNow,
        maxAgeMs: MAX_AGE_MS,
      }),
    );

    expect(result.current.persistedState).toEqual(progress);
    expect(result.current.showRestartPrompt).toBe(true);
  });

  it.each([
    ["a mismatched flow ID", storedProgress({ flowId: "another-flow" })],
    ["an empty step ID", storedProgress({ currentStepId: "" })],
    ["a whitespace-only step ID", storedProgress({ currentStepId: "   " })],
    ["a negative timestamp", storedProgress({ updatedAt: -1 })],
    ["a future timestamp", storedProgress({ updatedAt: CURRENT_TIME + 1 })],
  ])("discards progress with %s", (_description, progress) => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(progress));

    const { result } = renderHook(() =>
      useRestartFlow({
        flowId: FLOW_ID,
        now: fixedNow,
        maxAgeMs: MAX_AGE_MS,
      }),
    );

    expect(result.current.persistedState).toBeNull();
    expect(result.current.showRestartPrompt).toBe(false);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("discards a non-finite timestamp parsed from JSON", () => {
    sessionStorage.setItem(
      STORAGE_KEY,
      `{"flowId":"${FLOW_ID}","currentStepId":"payment","updatedAt":1e309}`,
    );

    const { result } = renderHook(() =>
      useRestartFlow({
        flowId: FLOW_ID,
        now: fixedNow,
        maxAgeMs: MAX_AGE_MS,
      }),
    );

    expect(result.current.persistedState).toBeNull();
    expect(result.current.showRestartPrompt).toBe(false);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("discards malformed JSON", () => {
    sessionStorage.setItem(STORAGE_KEY, "{not-json");

    const { result } = renderHook(() =>
      useRestartFlow({
        flowId: FLOW_ID,
        now: fixedNow,
        maxAgeMs: MAX_AGE_MS,
      }),
    );

    expect(result.current.persistedState).toBeNull();
    expect(result.current.showRestartPrompt).toBe(false);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])(
    "does not resume progress with invalid maxAgeMs %s",
    (maxAgeMs) => {
      const progress = storedProgress();
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(progress));

      const { result } = renderHook(() =>
        useRestartFlow({
          flowId: FLOW_ID,
          now: fixedNow,
          maxAgeMs,
        }),
      );

      expect(result.current.persistedState).toBeNull();
      expect(result.current.showRestartPrompt).toBe(false);
      expect(sessionStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(progress));
    },
  );
});
