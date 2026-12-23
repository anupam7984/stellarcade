extern crate std;

use soroban_sdk::{testutils::Address as _, vec, Address, Env};

use crate::{BoundMemberPayout, Error, SquadRewards, SquadRewardsClient};

fn setup() -> (
    Env,
    Address,
    soroban_sdk::Address,
    SquadRewardsClient<'static>,
) {
    let env = Env::default();
    let admin = Address::generate(&env);
    let id = env.register(SquadRewards, ());
    let client = SquadRewardsClient::new(&env, &id);
    env.mock_all_auths();
    client.init(&admin);
    (env, admin, id, client)
}

#[test]
fn team_payout_coverage_success_path() {
    let (env, admin, _id, client) = setup();
    let member0 = Address::generate(&env);
    let payouts = vec![
        &env,
        BoundMemberPayout {
            member_index: 0,
            member: member0.clone(),
            amount: 100,
            claimed: false,
        },
        BoundMemberPayout {
            member_index: 1,
            member: Address::generate(&env),
            amount: 200,
            claimed: false,
        },
    ];
    client.fund_pool(&admin, &300);
    client.register_bound_members(&admin, &payouts);
    client.claim_for(&member0, &0);

    let coverage = client.team_payout_coverage();
    assert_eq!(coverage.total_members, 2);
    assert_eq!(coverage.claimed_count, 1);
    assert_eq!(coverage.unclaimed_count, 1);
    assert_eq!(coverage.total_amount, 300);
    assert_eq!(coverage.claimed_amount, 100);
}

#[test]
fn claim_readiness_empty_state() {
    let (_env, _admin, _id, client) = setup();
    let readiness = client.claim_readiness();
    assert!(!readiness.is_ready);
    assert_eq!(readiness.members_registered, 0);
    assert!(!readiness.pool_funded);
}

#[test]
fn claim_readiness_with_members_and_pool() {
    let (env, admin, _id, client) = setup();
    let payouts = vec![
        &env,
        BoundMemberPayout {
            member_index: 0,
            member: Address::generate(&env),
            amount: 500,
            claimed: false,
        },
    ];
    client.fund_pool(&admin, &500);
    client.register_bound_members(&admin, &payouts);

    let readiness = client.claim_readiness();
    assert!(readiness.is_ready);
    assert_eq!(readiness.members_registered, 1);
    assert!(readiness.pool_funded);
    assert_eq!(readiness.total_pool, 500);
}

// Regression for #1742: only the bound member principal may consume a claim
// marker; unauthorized, duplicate and unknown claims leave records unchanged.
#[test]
fn claim_requires_bound_member_and_rejects_duplicates() {
    let (env, admin, _id, client) = setup();
    let member0 = Address::generate(&env);
    let member1 = Address::generate(&env);
    let intruder = Address::generate(&env);
    let payouts = vec![
        &env,
        BoundMemberPayout {
            member_index: 0,
            member: member0.clone(),
            amount: 100,
            claimed: false,
        },
        BoundMemberPayout {
            member_index: 1,
            member: member1.clone(),
            amount: 200,
            claimed: false,
        },
    ];
    client.fund_pool(&admin, &300);
    client.register_bound_members(&admin, &payouts);

    let denied = client.try_claim_for(&intruder, &0);
    assert_eq!(denied, Err(Ok(Error::NotAuthorized)));
    let untouched = client.team_payout_coverage();
    assert_eq!(untouched.claimed_count, 0);
    assert_eq!(untouched.claimed_amount, 0);

    client.claim_for(&member0, &0);
    let after = client.team_payout_coverage();
    assert_eq!(after.claimed_count, 1);
    assert_eq!(after.claimed_amount, 100);
    assert_eq!(after.unclaimed_count, 1);

    let duplicate = client.try_claim_for(&member0, &0);
    assert_eq!(duplicate, Err(Ok(Error::AlreadyClaimed)));
    let unknown = client.try_claim_for(&member1, &99);
    assert_eq!(unknown, Err(Ok(Error::MemberNotFound)));

    let final_coverage = client.team_payout_coverage();
    assert_eq!(final_coverage.claimed_count, 1);
    assert_eq!(final_coverage.claimed_amount, 100);
    assert_eq!(final_coverage.total_members, 2);
}

#[test]
fn migrate_legacy_members_preserves_claim_flags_and_amounts() {
    use crate::types::MemberPayout;
    use crate::OwnerBinding;
    use soroban_sdk::symbol_short;

    let (env, admin, id, client) = setup();
    let already_claimed = Address::generate(&env);
    let new_claimant = Address::generate(&env);
    let legacy = vec![
        &env,
        MemberPayout {
            member_index: 9,
            amount: 300,
            claimed: true,
        },
        MemberPayout {
            member_index: 2,
            amount: 700,
            claimed: false,
        },
    ];
    env.as_contract(&id, || {
        env.storage()
            .instance()
            .set(&symbol_short!("members"), &legacy)
    });
    client.fund_pool(&admin, &1000);
    let coverage = client.team_payout_coverage();
    assert_eq!(coverage.claimed_amount, 300);
    assert_eq!(coverage.total_amount, 1000);
    assert!(!client.claim_readiness().is_ready);
    assert_eq!(
        client.try_claim_for(&new_claimant, &2),
        Err(Ok(Error::MigrationRequired))
    );
    assert_eq!(
        client.try_register_bound_members(&admin, &vec![&env]),
        Err(Ok(Error::MigrationRequired))
    );

    let mut bindings = vec![&env];
    bindings.push_back(OwnerBinding {
        index: 9,
        owner: already_claimed.clone(),
    });
    bindings.push_back(OwnerBinding {
        index: 3,
        owner: new_claimant.clone(),
    });
    assert_eq!(
        client.try_migrate_members(&new_claimant, &bindings),
        Err(Ok(Error::NotAuthorized))
    );
    assert_eq!(
        client.try_migrate_members(&admin, &bindings),
        Err(Ok(Error::InvalidBindings))
    );
    assert_eq!(client.team_payout_coverage(), coverage);
    bindings.pop_back();
    bindings.push_back(OwnerBinding {
        index: 2,
        owner: new_claimant.clone(),
    });

    client.migrate_members(&admin, &bindings);
    let recorded_auth = env.auths();
    assert_eq!(recorded_auth.len(), 1);
    assert_eq!(recorded_auth[0].0, admin);
    env.as_contract(&id, || {
        assert!(!env.storage().instance().has(&symbol_short!("members")));
    });
    assert_eq!(client.team_payout_coverage(), coverage);
    assert!(client.claim_readiness().is_ready);
    assert_eq!(
        client.try_claim_for(&already_claimed, &9),
        Err(Ok(Error::AlreadyClaimed))
    );
    client.claim_for(&new_claimant, &2);
    assert_eq!(client.team_payout_coverage().claimed_amount, 1000);
    assert_eq!(
        client.try_migrate_members(&admin, &bindings),
        Err(Ok(Error::NoLegacyRecords))
    );
    assert_eq!(client.team_payout_coverage().claimed_amount, 1000);
}

#[test]
fn legacy_index_only_requires_owner_auth_and_new_records_require_bindings() {
    let (env, admin, _id, client) = setup();
    let owner = Address::generate(&env);
    let legacy = vec![
        &env,
        crate::MemberPayout {
            member_index: 3,
            amount: 100,
            claimed: false,
        },
    ];
    assert_eq!(
        client.try_register_members(&admin, &legacy),
        Err(Ok(Error::InvalidBindings))
    );
    let records = vec![
        &env,
        BoundMemberPayout {
            member_index: 3,
            member: owner.clone(),
            amount: 100,
            claimed: false,
        },
    ];
    client.register_bound_members(&admin, &records);
    assert_eq!(
        client.try_register_members(&admin, &legacy),
        Err(Ok(Error::InvalidBindings))
    );
    let mut duplicates = records.clone();
    duplicates.push_back(records.get(0).unwrap());
    assert_eq!(
        client.try_register_bound_members(&admin, &duplicates),
        Err(Ok(Error::InvalidBindings))
    );
    env.mock_auths(&[]);
    assert!(client.try_claim(&3).is_err());
    assert_eq!(client.team_payout_coverage().claimed_count, 0);
    env.mock_all_auths();
    client.claim(&3);
    assert_eq!(env.auths()[0].0, owner);
    assert_eq!(client.team_payout_coverage().claimed_count, 1);
}
