/**
 * Persists a short list of recently-used wallet accounts in localStorage.
 * Kept intentionally simple: no encryption, no expiry - just address + metadata.
 */

import { StrKey } from '@stellar/stellar-sdk';
import type { RecentAccount } from '../components/AccountSwitcher.types';

const STORAGE_KEY = 'stc_recent_accounts_v1';
const MAX_ENTRIES = 5;
const MAX_LABEL_LENGTH = 64;
const MAX_PROVIDER_LENGTH = 64;
const MAX_NETWORK_LENGTH = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeTimestamp(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

function normalizeText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, maxLength);
}

function normalizeAccount(value: unknown): RecentAccount | null {
  if (!isRecord(value)) {
    return null;
  }

  const address = typeof value.address === 'string' ? value.address.trim() : '';
  if (!StrKey.isValidEd25519PublicKey(address)) {
    return null;
  }

  const lastUsedAt = normalizeTimestamp(value.lastUsedAt);
  if (lastUsedAt === null) {
    return null;
  }

  const account: RecentAccount = { address, lastUsedAt };
  const label = normalizeText(value.label, MAX_LABEL_LENGTH);
  const providerName = normalizeText(value.providerName, MAX_PROVIDER_LENGTH);
  const network = normalizeText(value.network, MAX_NETWORK_LENGTH);
  if (label) account.label = label;
  if (providerName) account.providerName = providerName;
  if (network) account.network = network;
  return account;
}

function sanitizeAccounts(value: unknown): RecentAccount[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const deduped = new Map<string, RecentAccount>();
  for (const entry of value) {
    const normalized = normalizeAccount(entry);
    if (!normalized) {
      continue;
    }
    const existing = deduped.get(normalized.address);
    if (!existing || normalized.lastUsedAt > existing.lastUsedAt) {
      deduped.set(normalized.address, normalized);
    }
  }

  return Array.from(deduped.values())
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
    .slice(0, MAX_ENTRIES);
}

function load(): RecentAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return sanitizeAccounts(parsed);
  } catch {
    return [];
  }
}

function save(accounts: RecentAccount[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeAccounts(accounts)));
  } catch {
    // localStorage may be unavailable (private-browsing limits, etc.)
  }
}

export function getRecentAccounts(): RecentAccount[] {
  return load();
}

export function recordAccountUsage(account: Omit<RecentAccount, 'lastUsedAt'>): void {
  const normalizedAddress = typeof account?.address === 'string' ? account.address.trim() : '';
  if (!StrKey.isValidEd25519PublicKey(normalizedAddress)) {
    return;
  }

  const existing = load().filter((a) => a.address !== normalizedAddress);
  const updated: RecentAccount = {
    address: normalizedAddress,
    lastUsedAt: Date.now(),
  };
  const label = normalizeText(account.label, MAX_LABEL_LENGTH);
  const providerName = normalizeText(account.providerName, MAX_PROVIDER_LENGTH);
  const network = normalizeText(account.network, MAX_NETWORK_LENGTH);
  if (label) updated.label = label;
  if (providerName) updated.providerName = providerName;
  if (network) updated.network = network;

  save([updated, ...existing]);
}

export function removeAccount(address: string): void {
  if (typeof address !== 'string' || !address.trim()) {
    return;
  }
  const next = load().filter((a) => a.address !== address.trim());
  save(next);
}

export function clearRecentAccounts(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}