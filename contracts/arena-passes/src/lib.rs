#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, Address, Env, Map, Vec};

mod storage;
#[cfg(test)]
mod test;
mod types;

pub use types::{BoundPassHolder, HolderUsageSnapshot, OwnerBinding, PassHolder, RenewalWindow};

/// Passes expire within this many seconds of expiry — renewal window is open.
const RENEWAL_WINDOW_SECS: u64 = 86_400; // 24 hours

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotAuthorized = 1,
    PassNotFound = 2,
    PassExpired = 3,
    NoUsesRemaining = 4,
    MigrationRequired = 5,
    InvalidBindings = 6,
    NoLegacyRecords = 7,
}

#[contract]
pub struct ArenaPasses;

#[contractimpl]
impl ArenaPasses {
    pub fn init(env: Env, admin: Address) {
        if storage::get_admin(&env).is_none() {
            storage::set_admin(&env, &admin);
        }
    }

    /// Legacy issuance cannot safely establish a new owner from an index.
    /// Use issue_bound_passes with explicit principals instead.
    /// Existing rows must be migrated first; this call never replaces records.
    pub fn issue_passes(env: Env, admin: Address, _records: Vec<PassHolder>) -> Result<(), Error> {
        admin.require_auth();
        if storage::get_admin(&env) != Some(admin) {
            return Err(Error::NotAuthorized);
        }
        if storage::needs_migration(&env) {
            return Err(Error::MigrationRequired);
        }
        Err(Error::InvalidBindings)
    }

    /// Replaces the bound records. Migrate legacy rows before replacing them.
    pub fn issue_bound_passes(
        env: Env,
        admin: Address,
        holders: Vec<BoundPassHolder>,
    ) -> Result<(), Error> {
        admin.require_auth();
        if storage::get_admin(&env) != Some(admin) {
            return Err(Error::NotAuthorized);
        }
        if storage::needs_migration(&env) {
            return Err(Error::MigrationRequired);
        }
        let mut seen = Map::new(&env);
        for row in holders.iter() {
            if seen.contains_key(row.holder_index) {
                return Err(Error::InvalidBindings);
            }
            seen.set(row.holder_index, true);
        }
        storage::set_holders(&env, &holders);
        Ok(())
    }

    /// Binds every legacy index to an owner from the stored admin's verified
    /// roster. No owner is inferred from an index. Preserves existing records
    /// and rejects missing, extra, ambiguous or repeated migrations. Legacy
    /// reads work before migration; mutations require the authenticated ABI.
    /// Simulate against the actual ledger and resource limits before upgrade.
    /// Obtain a verified roster and migrate before enabling writes on an upgraded
    /// deployment. Downgrading the contract after migration is not supported.
    pub fn migrate_holders(
        env: Env,
        admin: Address,
        bindings: Vec<OwnerBinding>,
    ) -> Result<(), Error> {
        admin.require_auth();
        if storage::get_admin(&env) != Some(admin) {
            return Err(Error::NotAuthorized);
        }
        if !storage::needs_migration(&env) {
            return Err(Error::NoLegacyRecords);
        }
        let legacy = storage::legacy_holders(&env);
        if legacy.len() != bindings.len() {
            return Err(Error::InvalidBindings);
        }
        let mut unused = Map::new(&env);
        for binding in bindings.iter() {
            if unused.contains_key(binding.index) {
                return Err(Error::InvalidBindings);
            }
            unused.set(binding.index, binding.owner);
        }
        let mut migrated = Vec::new(&env);
        for old in legacy.iter() {
            let owner = unused.get(old.holder_index).ok_or(Error::InvalidBindings)?;
            unused.remove(old.holder_index);
            migrated.push_back(BoundPassHolder {
                holder: owner,
                holder_index: old.holder_index,
                uses_remaining: old.uses_remaining,
                issued_at: old.issued_at,
                expires_at: old.expires_at,
            });
        }
        storage::finish_migration(&env, &migrated);
        Ok(())
    }

    /// Preserves the original index-only ABI, but requires authorization
    /// by the stored owner. Unbound legacy rows fail closed until migration.
    pub fn use_pass(env: Env, holder_index: u32) -> Result<(), Error> {
        if storage::needs_migration(&env) {
            return Err(Error::MigrationRequired);
        }
        for row in storage::get_holders(&env).iter() {
            if row.holder_index == holder_index {
                return Self::use_pass_for(env.clone(), row.holder, holder_index);
            }
        }
        Err(Error::PassNotFound)
    }

    /// Explicit-owner form for new clients.
    pub fn use_pass_for(env: Env, caller: Address, holder_index: u32) -> Result<(), Error> {
        caller.require_auth();
        if storage::needs_migration(&env) {
            return Err(Error::MigrationRequired);
        }
        let now = env.ledger().timestamp();
        let mut holders = storage::get_holders(&env);
        for i in 0..holders.len() {
            let mut h = holders.get(i).unwrap();
            if h.holder_index != holder_index {
                continue;
            }
            if h.holder != caller {
                return Err(Error::NotAuthorized);
            }
            if now >= h.expires_at {
                return Err(Error::PassExpired);
            }
            if h.uses_remaining == 0 {
                return Err(Error::NoUsesRemaining);
            }
            h.uses_remaining -= 1;
            holders.set(i, h);
            storage::set_holders(&env, &holders);
            return Ok(());
        }
        Err(Error::PassNotFound)
    }

    pub fn holder_usage_snapshot(env: Env) -> HolderUsageSnapshot {
        let now = env.ledger().timestamp();
        let holders = storage::read_holders(&env);
        let total_holders = holders.len();
        let mut active_holders = 0u32;
        let mut expired_holders = 0u32;
        let mut total_uses_remaining = 0u32;
        for i in 0..holders.len() {
            let h = holders.get(i).unwrap();
            if h.expires_at > now {
                active_holders += 1;
                total_uses_remaining += h.uses_remaining;
            } else {
                expired_holders += 1;
            }
        }
        HolderUsageSnapshot {
            total_holders,
            active_holders,
            expired_holders,
            total_uses_remaining,
        }
    }

    pub fn renewal_window(env: Env, holder_index: u32) -> RenewalWindow {
        let now = env.ledger().timestamp();
        let holders = storage::read_holders(&env);
        for i in 0..holders.len() {
            let h = holders.get(i).unwrap();
            if h.holder_index == holder_index {
                // Saturating subtraction keeps the zero-state correct for an
                // already-expired pass without a manual underflow guard that
                // clippy -D warnings rejects (#1592).
                let seconds_until_expiry = h.expires_at.saturating_sub(now);
                let in_renewal_window =
                    h.expires_at > now && seconds_until_expiry <= RENEWAL_WINDOW_SECS;
                return RenewalWindow {
                    holder_index,
                    is_found: true,
                    in_renewal_window,
                    seconds_until_expiry,
                };
            }
        }
        RenewalWindow {
            holder_index,
            is_found: false,
            in_renewal_window: false,
            seconds_until_expiry: 0,
        }
    }
}
