import { DraftRecoveryService } from "./draft-recovery";

const service = DraftRecoveryService.getInstance();

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    for (const key of this.values.keys()) {
      this.removeItem(key);
    }
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
    Reflect.deleteProperty(this, key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
    Object.defineProperty(this, key, {
      configurable: true,
      enumerable: true,
      value: String(value),
    });
  }
}

describe("DraftRecoveryService autosave timers", () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = new MemoryStorage();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: storage,
    });
    service.clearAllDrafts();
    storage.clear();
  });

  afterEach(() => {
    service.clearAllDrafts();
    storage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("replaces an existing autosave and protects its successor from stale cleanup", () => {
    const previousData = vi.fn(() => ({ value: "previous" }));
    const currentData = vi.fn(() => ({ value: "current" }));
    const previousCleanup = service.setupAutoSave(
      "replaced",
      previousData,
      100
    );

    service.setupAutoSave("replaced", currentData, 100);
    vi.advanceTimersByTime(100);

    expect(previousData).not.toHaveBeenCalled();
    expect(currentData).toHaveBeenCalledTimes(1);

    previousCleanup();
    vi.advanceTimersByTime(100);

    expect(currentData).toHaveBeenCalledTimes(2);
    expect(service.getDraft("replaced")?.data).toEqual({ value: "current" });
  });

  it("clears every interval and prevents later storage writes", () => {
    const setItem = vi.spyOn(storage, "setItem");
    const getFormData = vi.fn(() => ({ value: "saved" }));

    service.setupAutoSave("all-cleared", getFormData, 100);
    vi.advanceTimersByTime(100);
    expect(setItem).toHaveBeenCalledTimes(1);

    service.clearAllDrafts();
    const writesAfterClear = setItem.mock.calls.length;
    expect(storage.getItem("stc_form_draft_v1_all-cleared")).toBeNull();

    vi.advanceTimersByTime(500);

    expect(setItem).toHaveBeenCalledTimes(writesAfterClear);
  });

  it("stops an individual draft interval before clearing its stored draft", () => {
    const setItem = vi.spyOn(storage, "setItem");
    const getFormData = vi.fn(() => ({ value: "saved" }));

    service.setupAutoSave("one-cleared", getFormData, 100);
    vi.advanceTimersByTime(100);
    expect(setItem).toHaveBeenCalledTimes(1);

    service.clearDraft("one-cleared");
    const writesAfterClear = setItem.mock.calls.length;
    expect(storage.getItem("stc_form_draft_v1_one-cleared")).toBeNull();

    vi.advanceTimersByTime(500);

    expect(setItem).toHaveBeenCalledTimes(writesAfterClear);
  });

  it("makes returned cleanup idempotent and prevents later storage writes", () => {
    const setItem = vi.spyOn(storage, "setItem");
    const getFormData = vi.fn(() => ({ value: "saved" }));
    const cleanup = service.setupAutoSave("cleaned-up", getFormData, 100);

    cleanup();
    cleanup();
    vi.advanceTimersByTime(500);

    expect(getFormData).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("uses the default interval when the debounce delay is omitted", () => {
    const getFormData = vi.fn(() => ({ value: "saved" }));

    service.setupAutoSave("default-delay", getFormData);
    vi.advanceTimersByTime(999);
    expect(getFormData).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(getFormData).toHaveBeenCalledTimes(1);
  });
});
