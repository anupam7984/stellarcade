use soroban_sdk::{testutils::Address as _, vec, Address, Env};

use super::*;
use crate::storage::{set_catalog, set_user_state};

#[test]
fn test_init_and_already_initialized() {
    let env = Env::default();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let admin = Address::generate(&env);

    assert!(client.try_init(&admin).is_ok());
    let reinit = client.try_init(&admin);
    assert!(reinit.is_err());
}

#[test]
fn test_active_perk_summary_unconfigured_catalog() {
    let env = Env::default();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let user = Address::generate(&env);

    let summary = client.active_perk_summary(&user);
    assert!(!summary.configured);
    assert_eq!(summary.points, 0);
    assert_eq!(summary.active_perk_id, 0);
    assert_eq!(summary.next_perk_id, 0);
}

#[test]
fn test_active_perk_summary_and_unlock_gap_happy_path() {
    let env = Env::default();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let user = Address::generate(&env);

    let tiers = vec![
        &env,
        PerkTier {
            perk_id: 1,
            required_points: 100,
        },
        PerkTier {
            perk_id: 2,
            required_points: 250,
        },
        PerkTier {
            perk_id: 3,
            required_points: 500,
        },
    ];

    env.as_contract(&contract_id, || {
        set_catalog(
            &env,
            &PerkCatalog {
                is_paused: false,
                tiers,
            },
        );

        set_user_state(
            &env,
            &user,
            &UserPerkState {
                user: user.clone(),
                points: 280,
            },
        );
    });

    let summary = client.active_perk_summary(&user);
    assert!(summary.configured);
    assert!(!summary.paused);
    assert_eq!(summary.points, 280);
    assert_eq!(summary.active_perk_id, 2);
    assert_eq!(summary.next_perk_id, 3);
    assert_eq!(summary.next_perk_required_points, 500);

    let gap = client.unlock_gap(&user);
    assert!(gap.configured);
    assert_eq!(gap.next_perk_id, 3);
    assert_eq!(gap.points_to_unlock, 220);
    assert!(!gap.all_perks_unlocked);
}

#[test]
fn test_unlock_gap_all_perks_unlocked() {
    let env = Env::default();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let user = Address::generate(&env);

    env.as_contract(&contract_id, || {
        set_catalog(
            &env,
            &PerkCatalog {
                is_paused: true,
                tiers: vec![
                    &env,
                    PerkTier {
                        perk_id: 10,
                        required_points: 10,
                    },
                    PerkTier {
                        perk_id: 20,
                        required_points: 20,
                    },
                ],
            },
        );

        set_user_state(
            &env,
            &user,
            &UserPerkState {
                user: user.clone(),
                points: 99,
            },
        );
    });

    let gap = client.unlock_gap(&user);
    assert!(gap.configured);
    assert!(gap.paused);
    assert_eq!(gap.next_perk_id, 0);
    assert_eq!(gap.points_to_unlock, 0);
    assert!(gap.all_perks_unlocked);
}

#[test]
fn test_set_catalog_before_init_is_not_initialized() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let catalog = PerkCatalog {
        is_paused: false,
        tiers: vec![
            &env,
            PerkTier {
                perk_id: 1,
                required_points: 1,
            },
        ],
    };
    let res = client.try_set_catalog(&admin, &catalog);
    assert_eq!(res, Err(Ok(Error::NotInitialized)));
}

// Regression for #1743: catalog and points are reachable only through the
// public client, and empty reads stay predictable before configuration.
#[test]
fn test_set_catalog_and_points_via_public_client() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    client.init(&admin);
    let user = Address::generate(&env);

    let before = client.active_perk_summary(&user);
    assert!(!before.configured);
    assert_eq!(before.points, 0);
    assert_eq!(before.active_perk_id, 0);
    assert_eq!(before.next_perk_id, 0);

    client.set_catalog(
        &admin,
        &PerkCatalog {
            is_paused: false,
            tiers: vec![
                &env,
                PerkTier {
                    perk_id: 1,
                    required_points: 100,
                },
                PerkTier {
                    perk_id: 2,
                    required_points: 250,
                },
                PerkTier {
                    perk_id: 3,
                    required_points: 500,
                },
            ],
        },
    );
    client.set_user_points(&admin, &user, &280u32);

    let summary = client.active_perk_summary(&user);
    assert!(summary.configured);
    assert!(!summary.paused);
    assert_eq!(summary.points, 280);
    assert_eq!(summary.active_perk_id, 2);
    assert_eq!(summary.active_perk_required_points, 250);
    assert_eq!(summary.next_perk_id, 3);
    assert_eq!(summary.next_perk_required_points, 500);

    let gap = client.unlock_gap(&user);
    assert_eq!(gap.next_perk_id, 3);
    assert_eq!(gap.points_to_unlock, 220);
    assert!(!gap.all_perks_unlocked);

    // Catalog replacement never fabricates or wipes user points.
    client.set_catalog(
        &admin,
        &PerkCatalog {
            is_paused: false,
            tiers: vec![
                &env,
                PerkTier {
                    perk_id: 7,
                    required_points: 280,
                },
            ],
        },
    );
    let replaced = client.active_perk_summary(&user);
    assert!(replaced.configured);
    assert_eq!(replaced.points, 280);
    assert_eq!(replaced.active_perk_id, 7);
    assert_eq!(replaced.next_perk_id, 0);
}

// Regression for #1743: callers outside the stored admin cannot mutate the
// catalog or point balances, and the previous state survives untouched.
#[test]
fn test_unauthorized_changes_leave_state_intact() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    client.init(&admin);
    let user = Address::generate(&env);
    let imposter = Address::generate(&env);

    client.set_catalog(
        &admin,
        &PerkCatalog {
            is_paused: false,
            tiers: vec![
                &env,
                PerkTier {
                    perk_id: 1,
                    required_points: 100,
                },
            ],
        },
    );
    client.set_user_points(&admin, &user, &100u32);

    let bad_catalog = PerkCatalog {
        is_paused: false,
        tiers: vec![
            &env,
            PerkTier {
                perk_id: 9,
                required_points: 1,
            },
        ],
    };
    let denied_catalog = client.try_set_catalog(&imposter, &bad_catalog);
    assert_eq!(denied_catalog, Err(Ok(Error::NotAuthorized)));

    let denied_points = client.try_set_user_points(&imposter, &user, &999u32);
    assert_eq!(denied_points, Err(Ok(Error::NotAuthorized)));

    let summary = client.active_perk_summary(&user);
    assert_eq!(summary.points, 100);
    assert_eq!(summary.active_perk_id, 1);
    assert_eq!(summary.next_perk_id, 0);
}

// Regression for #1743: malformed catalogs are rejected and leave the
// previously configured catalog and user points unchanged.
#[test]
fn test_malformed_catalog_rejected_previous_state_intact() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(ProfilePerks, ());
    let client = ProfilePerksClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    client.init(&admin);
    let user = Address::generate(&env);

    client.set_catalog(
        &admin,
        &PerkCatalog {
            is_paused: false,
            tiers: vec![
                &env,
                PerkTier {
                    perk_id: 1,
                    required_points: 100,
                },
                PerkTier {
                    perk_id: 2,
                    required_points: 250,
                },
            ],
        },
    );
    client.set_user_points(&admin, &user, &150u32);

    let zero_id = PerkCatalog {
        is_paused: false,
        tiers: vec![
            &env,
            PerkTier {
                perk_id: 0,
                required_points: 10,
            },
        ],
    };
    let res_zero = client.try_set_catalog(&admin, &zero_id);
    assert_eq!(res_zero, Err(Ok(Error::InvalidCatalog)));

    let duplicate_ids = PerkCatalog {
        is_paused: false,
        tiers: vec![
            &env,
            PerkTier {
                perk_id: 5,
                required_points: 10,
            },
            PerkTier {
                perk_id: 5,
                required_points: 20,
            },
        ],
    };
    let res_duplicate = client.try_set_catalog(&admin, &duplicate_ids);
    assert_eq!(res_duplicate, Err(Ok(Error::InvalidCatalog)));

    let unordered = PerkCatalog {
        is_paused: false,
        tiers: vec![
            &env,
            PerkTier {
                perk_id: 3,
                required_points: 250,
            },
            PerkTier {
                perk_id: 4,
                required_points: 100,
            },
        ],
    };
    let res_unordered = client.try_set_catalog(&admin, &unordered);
    assert_eq!(res_unordered, Err(Ok(Error::InvalidCatalog)));

    let summary = client.active_perk_summary(&user);
    assert!(summary.configured);
    assert_eq!(summary.points, 150);
    assert_eq!(summary.active_perk_id, 1);
    assert_eq!(summary.next_perk_id, 2);
    assert_eq!(summary.next_perk_required_points, 250);
}
