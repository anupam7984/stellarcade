# Draft recovery service

`setupAutoSave(formId, getFormData, debounceMs)` replaces any autosave interval
already registered for the same form ID. Its returned cleanup stops only the
interval it created, so a stale cleanup cannot cancel a replacement. `clearDraft`
and `clearAllDrafts` stop their intervals before removing stored drafts; canceled
interval callbacks cannot write drafts afterward. Cleanup for an ID with no
registered interval is a no-op, and repeated cleanup is safe.

The TypeScript API requires a `formId` and `getFormData` callback but does not
perform runtime argument validation; an empty form ID is treated literally as
an ID. The optional interval defaults to 1000 ms. Other delays, including zero
or negative values, are passed to the platform's `setInterval`, whose native
delay coercion applies.

# Recent accounts

Recent-account history restores only records with checksum-valid Stellar
public keys and finite, non-negative Unix timestamps. Optional string
metadata is trimmed and bounded (64 characters for label/provider; 32 for
network); malformed records are ignored. Duplicate addresses keep the newest
entry and the list is sorted and capped at five. Invalid or inaccessible
localStorage falls back to an empty list without crashing.
