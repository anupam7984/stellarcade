#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, Address, Env, Map, Vec};

mod storage;
#[cfg(test)]
mod test;
mod types;

pub use types::{
    BoundMemberPayout, ClaimReadiness, MemberPayout, OwnerBinding, TeamPayoutCoverage,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotAuthorized = 1,
    MemberNotFound = 2,
    AlreadyClaimed = 3,
    MigrationRequired = 4,
    InvalidBindings = 5,
    NoLegacyRecords = 6,
}

#[contract]
pub struct SquadRewards;

#[contractimpl]
impl SquadRewards {
    pub fn init(env: Env, admin: Address) {
        if storage::get_admin(&env).is_none() {
            storage::set_admin(&env, &admin);
        }
    }

    pub fn fund_pool(env: Env, admin: Address, amount: i128) {
        admin.require_auth();
        if storage::get_admin(&env) == Some(admin) {
            storage::set_pool(&env, amount);
        }
    }

    /// Legacy issuance cannot safely establish a new owner from an index.
    /// Use register_bound_members with explicit principals instead.
    /// Existing rows must be migrated first; this call never replaces records.
    pub fn register_members(
        env: Env,
        admin: Address,
        _records: Vec<MemberPayout>,
    ) -> Result<(), Error> {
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
    pub fn register_bound_members(
        env: Env,
        admin: Address,
        payouts: Vec<BoundMemberPayout>,
    ) -> Result<(), Error> {
        admin.require_auth();
        if storage::get_admin(&env) != Some(admin) {
            return Err(Error::NotAuthorized);
        }
        if storage::needs_migration(&env) {
            return Err(Error::MigrationRequired);
        }
        let mut seen = Map::new(&env);
        for row in payouts.iter() {
            if seen.contains_key(row.member_index) {
                return Err(Error::InvalidBindings);
            }
            seen.set(row.member_index, true);
        }
        storage::set_members(&env, &payouts);
        Ok(())
    }

    /// Binds every legacy index to an owner from the stored admin's verified
    /// roster. No owner is inferred from an index. Preserves existing records
    /// and rejects missing, extra, ambiguous or repeated migrations. Legacy
    /// reads work before migration; mutations require the authenticated ABI.
    /// Simulate against the actual ledger and resource limits before upgrade.
    /// Obtain a verified roster and migrate before enabling writes on an upgraded
    /// deployment. Downgrading the contract after migration is not supported.
    pub fn migrate_members(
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
        let legacy = storage::legacy_members(&env);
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
            let owner = unused.get(old.member_index).ok_or(Error::InvalidBindings)?;
            unused.remove(old.member_index);
            migrated.push_back(BoundMemberPayout {
                member: owner,
                member_index: old.member_index,
                amount: old.amount,
                claimed: old.claimed,
            });
        }
        storage::finish_migration(&env, &migrated);
        Ok(())
    }

    /// Marks the caller's own member record as claimed. Flipping this record
    /// alone is not proof that any token transfer happened.
    /// Preserves the original index-only ABI, but requires authorization
    /// by the stored owner. Unbound legacy rows fail closed until migration.
    pub fn claim(env: Env, member_index: u32) -> Result<(), Error> {
        if storage::needs_migration(&env) {
            return Err(Error::MigrationRequired);
        }
        for row in storage::get_members(&env).iter() {
            if row.member_index == member_index {
                return Self::claim_for(env.clone(), row.member, member_index);
            }
        }
        Err(Error::MemberNotFound)
    }

    /// Explicit-owner form for new clients.
    pub fn claim_for(env: Env, caller: Address, member_index: u32) -> Result<(), Error> {
        caller.require_auth();
        if storage::needs_migration(&env) {
            return Err(Error::MigrationRequired);
        }
        let mut members = storage::get_members(&env);
        for i in 0..members.len() {
            let mut m = members.get(i).unwrap();
            if m.member_index != member_index {
                continue;
            }
            if m.member != caller {
                return Err(Error::NotAuthorized);
            }
            if m.claimed {
                return Err(Error::AlreadyClaimed);
            }
            m.claimed = true;
            members.set(i, m);
            storage::set_members(&env, &members);
            return Ok(());
        }
        Err(Error::MemberNotFound)
    }

    pub fn team_payout_coverage(env: Env) -> TeamPayoutCoverage {
        let members = storage::read_members(&env);
        let total_members = members.len();
        let mut claimed_count = 0u32;
        let mut total_amount = 0i128;
        let mut claimed_amount = 0i128;
        for i in 0..members.len() {
            let m = members.get(i).unwrap();
            total_amount += m.amount;
            if m.claimed {
                claimed_count += 1;
                claimed_amount += m.amount;
            }
        }
        TeamPayoutCoverage {
            total_members,
            claimed_count,
            unclaimed_count: total_members - claimed_count,
            total_amount,
            claimed_amount,
        }
    }

    pub fn claim_readiness(env: Env) -> ClaimReadiness {
        let members = storage::read_members(&env);
        let pool = storage::get_pool(&env);
        ClaimReadiness {
            is_ready: !storage::needs_migration(&env) && !members.is_empty() && pool > 0,
            members_registered: members.len(),
            pool_funded: pool > 0,
            total_pool: pool,
        }
    }
}
