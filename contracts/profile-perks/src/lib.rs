#![no_std]

mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

use crate::{
    storage::{get_catalog, get_user_state},
    types::{ActivePerkSummary, UnlockGapSnapshot},
};
pub use types::{PerkCatalog, PerkTier, UserPerkState};

const BUMP_AMOUNT: u32 = 518_400;
const LIFETIME_THRESHOLD: u32 = BUMP_AMOUNT / 2;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Catalog,
    UserState(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    NotAuthorized = 3,
    InvalidCatalog = 4,
}

#[contract]
pub struct ProfilePerks;

#[contractimpl]
impl ProfilePerks {
    pub fn init(env: Env, admin: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        Ok(())
    }

    /// Replaces the stored perk catalog. Requires the stored admin.
    /// Invalid catalogs (zero or duplicate perk IDs, non-increasing thresholds)
    /// are rejected and the previous catalog stays active; replacing a catalog
    /// never changes stored user points.
    pub fn set_catalog(env: Env, admin: Address, catalog: PerkCatalog) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        validate_catalog(&catalog)?;
        storage::set_catalog(&env, &catalog);
        Ok(())
    }

    /// Sets the stored point balance for a user. Requires the stored admin.
    pub fn set_user_points(
        env: Env,
        admin: Address,
        user: Address,
        points: u32,
    ) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        let state = UserPerkState {
            user: user.clone(),
            points,
        };
        storage::set_user_state(&env, &user, &state);
        Ok(())
    }

    /// Returns the currently active perk summary for a user profile.
    ///
    /// Empty/missing behavior:
    /// - Not-yet-configured catalogs return `configured = false` with zero-value fields.
    /// - Unknown users default to `points = 0`.
    pub fn active_perk_summary(env: Env, user: Address) -> ActivePerkSummary {
        let points = get_user_state(&env, &user).map(|s| s.points).unwrap_or(0);
        let maybe_catalog = get_catalog(&env);

        let Some(catalog) = maybe_catalog else {
            return ActivePerkSummary {
                user,
                configured: false,
                paused: false,
                points: 0,
                active_perk_id: 0,
                active_perk_required_points: 0,
                next_perk_id: 0,
                next_perk_required_points: 0,
            };
        };

        let mut active_perk_id = 0u32;
        let mut active_required_points = 0u32;
        let mut next_perk_id = 0u32;
        let mut next_required_points = 0u32;

        for tier in catalog.tiers.iter() {
            if points >= tier.required_points {
                active_perk_id = tier.perk_id;
                active_required_points = tier.required_points;
            } else if next_perk_id == 0 {
                next_perk_id = tier.perk_id;
                next_required_points = tier.required_points;
            }
        }

        ActivePerkSummary {
            user,
            configured: true,
            paused: catalog.is_paused,
            points,
            active_perk_id,
            active_perk_required_points: active_required_points,
            next_perk_id,
            next_perk_required_points: next_required_points,
        }
    }

    /// Backwards-compatible alias for the active perk snapshot accessor.
    pub fn active_perk_snapshot(env: Env, user: Address) -> ActivePerkSummary {
        Self::active_perk_summary(env, user)
    }

    /// Returns unlock-gap info for the next perk in the active catalog.
    ///
    /// Zero-value conventions:
    /// - Not-yet-configured catalogs return `configured = false`.
    /// - If all perks are unlocked, `points_to_unlock = 0` and `all_perks_unlocked = true`.
    pub fn unlock_gap(env: Env, user: Address) -> UnlockGapSnapshot {
        let summary = Self::active_perk_summary(env, user.clone());

        if !summary.configured {
            return UnlockGapSnapshot {
                user,
                configured: false,
                paused: false,
                points: 0,
                next_perk_id: 0,
                points_to_unlock: 0,
                all_perks_unlocked: false,
            };
        }

        let all_perks_unlocked = summary.next_perk_id == 0;
        let points_to_unlock = if all_perks_unlocked {
            0
        } else {
            summary
                .next_perk_required_points
                .saturating_sub(summary.points)
        };

        UnlockGapSnapshot {
            user,
            configured: true,
            paused: summary.paused,
            points: summary.points,
            next_perk_id: summary.next_perk_id,
            points_to_unlock,
            all_perks_unlocked,
        }
    }

    /// Backwards-compatible alias for the next-perk gap accessor.
    pub fn expiration_gap(env: Env, user: Address) -> UnlockGapSnapshot {
        Self::unlock_gap(env, user)
    }
}

fn require_admin(env: &Env, caller: &Address) -> Result<(), Error> {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(Error::NotInitialized)?;
    caller.require_auth();
    if &admin != caller {
        return Err(Error::NotAuthorized);
    }
    Ok(())
}

fn validate_catalog(catalog: &PerkCatalog) -> Result<(), Error> {
    let len = catalog.tiers.len();
    for i in 0..len {
        let tier = catalog.tiers.get(i).unwrap();
        if tier.perk_id == 0 {
            return Err(Error::InvalidCatalog);
        }
        for j in (i + 1)..len {
            if catalog.tiers.get(j).unwrap().perk_id == tier.perk_id {
                return Err(Error::InvalidCatalog);
            }
        }
        if i > 0 {
            let prev = catalog.tiers.get(i - 1).unwrap();
            if tier.required_points <= prev.required_points {
                return Err(Error::InvalidCatalog);
            }
        }
    }
    Ok(())
}
