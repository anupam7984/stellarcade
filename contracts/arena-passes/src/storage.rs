use soroban_sdk::{symbol_short, Address, Env, Vec};

use crate::types::{BoundPassHolder, PassHolder};

const ADMIN: soroban_sdk::Symbol = symbol_short!("admin");
#[soroban_sdk::contracttype]
enum DataKey {
    BoundRecords,
}

pub fn set_admin(env: &Env, admin: &Address) {
    env.storage().instance().set(&ADMIN, admin);
}
pub fn get_admin(env: &Env) -> Option<Address> {
    env.storage().instance().get(&ADMIN)
}
pub fn set_holders(env: &Env, holders: &Vec<BoundPassHolder>) {
    env.storage()
        .instance()
        .set(&DataKey::BoundRecords, holders);
}
pub fn finish_migration(env: &Env, rows: &Vec<BoundPassHolder>) {
    set_holders(env, rows);
    // Soroban commits both operations together. Avoid retaining a second
    // full collection in instance storage after migration.
    env.storage().instance().remove(&symbol_short!("holders"));
}
pub fn get_holders(env: &Env) -> Vec<BoundPassHolder> {
    env.storage()
        .instance()
        .get(&DataKey::BoundRecords)
        .unwrap_or_else(|| Vec::new(env))
}

pub fn legacy_holders(env: &Env) -> Vec<PassHolder> {
    env.storage()
        .instance()
        .get(&symbol_short!("holders"))
        .unwrap_or_else(|| Vec::new(env))
}

pub fn has_bound_holders(env: &Env) -> bool {
    env.storage().instance().has(&DataKey::BoundRecords)
}

pub fn needs_migration(env: &Env) -> bool {
    !has_bound_holders(env) && !legacy_holders(env).is_empty()
}

pub fn read_holders(env: &Env) -> Vec<PassHolder> {
    if !has_bound_holders(env) {
        return legacy_holders(env);
    }
    let mut rows = Vec::new(env);
    for v in get_holders(env).iter() {
        rows.push_back(PassHolder {
            holder_index: v.holder_index,
            uses_remaining: v.uses_remaining,
            issued_at: v.issued_at,
            expires_at: v.expires_at,
        });
    }
    rows
}
