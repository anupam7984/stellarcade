use soroban_sdk::{symbol_short, Env, Vec};

use crate::types::{BoundMemberPayout, MemberPayout};

const ADMIN: soroban_sdk::Symbol = symbol_short!("admin");
const POOL: soroban_sdk::Symbol = symbol_short!("pool");
#[soroban_sdk::contracttype]
enum DataKey {
    BoundRecords,
}

pub fn set_admin(env: &Env, admin: &soroban_sdk::Address) {
    env.storage().instance().set(&ADMIN, admin);
}
pub fn get_admin(env: &Env) -> Option<soroban_sdk::Address> {
    env.storage().instance().get(&ADMIN)
}
pub fn set_pool(env: &Env, amount: i128) {
    env.storage().instance().set(&POOL, &amount);
}
pub fn get_pool(env: &Env) -> i128 {
    env.storage().instance().get(&POOL).unwrap_or(0)
}
pub fn set_members(env: &Env, members: &Vec<BoundMemberPayout>) {
    env.storage()
        .instance()
        .set(&DataKey::BoundRecords, members);
}
pub fn finish_migration(env: &Env, rows: &Vec<BoundMemberPayout>) {
    set_members(env, rows);
    // Soroban commits both operations together. Avoid retaining a second
    // full collection in instance storage after migration.
    env.storage().instance().remove(&symbol_short!("members"));
}
pub fn get_members(env: &Env) -> Vec<BoundMemberPayout> {
    env.storage()
        .instance()
        .get(&DataKey::BoundRecords)
        .unwrap_or_else(|| Vec::new(env))
}

pub fn legacy_members(env: &Env) -> Vec<MemberPayout> {
    env.storage()
        .instance()
        .get(&symbol_short!("members"))
        .unwrap_or_else(|| Vec::new(env))
}

pub fn has_bound_members(env: &Env) -> bool {
    env.storage().instance().has(&DataKey::BoundRecords)
}

pub fn needs_migration(env: &Env) -> bool {
    !has_bound_members(env) && !legacy_members(env).is_empty()
}

pub fn read_members(env: &Env) -> Vec<MemberPayout> {
    if !has_bound_members(env) {
        return legacy_members(env);
    }
    let mut rows = Vec::new(env);
    for v in get_members(env).iter() {
        rows.push_back(MemberPayout {
            member_index: v.member_index,
            amount: v.amount,
            claimed: v.claimed,
        });
    }
    rows
}
