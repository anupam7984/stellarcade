use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{Address, Env};

fn setup<'a>() -> (Env, Address, WalletClaimsV2Client<'a>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);
    let contract_id = env.register(WalletClaimsV2, ());
    let client = WalletClaimsV2Client::new(&env, &contract_id);
    let admin = Address::generate(&env);
    client.init(&admin);
    (env, admin, client)
}

#[test]
fn claim_pressure_snapshot_counts_pending_matured_and_settled_claims() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);
    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &false);
    client.queue_claim(&admin, &1u64, &wallet, &150i128, &900u64);
    client.queue_claim(&admin, &2u64, &wallet, &90i128, &1_500u64);
    client.queue_claim(&admin, &3u64, &wallet, &250i128, &2_000u64);
    client.settle_claim(&admin, &1u64);

    let snapshot = client.claim_pressure_snapshot(&wallet);
    assert_eq!(snapshot.total_claims, 3);
    assert_eq!(snapshot.settled_claims, 1);
    assert_eq!(snapshot.pending_claims, 2);
    assert_eq!(snapshot.matured_claims, 0);
    assert_eq!(snapshot.pending_amount, 340);

    env.ledger().set_timestamp(1_600);
    let matured = client.claim_pressure_snapshot(&wallet);
    assert_eq!(matured.pending_claims, 1);
    assert_eq!(matured.matured_claims, 1);
}

#[test]
fn cooldown_threshold_accessor_returns_missing_defaults_and_blocking_window() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);

    let missing = client.cooldown_threshold_accessor(&wallet);
    assert!(!missing.policy_exists);
    assert!(!missing.currently_blocked);

    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &false);
    client.queue_claim(&admin, &9u64, &wallet, &200i128, &1_800u64);
    let blocked = client.cooldown_threshold_accessor(&wallet);
    assert!(blocked.policy_exists);
    assert!(blocked.currently_blocked);
    assert_eq!(blocked.next_available_at, 1_800);
    assert_eq!(blocked.seconds_until_next_window, 800);

    env.ledger().set_timestamp(1_900);
    let open = client.cooldown_threshold_accessor(&wallet);
    assert!(!open.currently_blocked);
    assert_eq!(open.seconds_until_next_window, 0);
}

#[test]
fn unauthorized_non_admin_cannot_manage_claims() {
    let (env, _admin, client) = setup();
    let imposter = Address::generate(&env);
    let wallet = Address::generate(&env);

    let res = client.try_set_cooldown_policy(&imposter, &wallet, &600u64, &100i128, &false);
    assert_eq!(res, Err(Ok(Error::NotAuthorized)));

    let res2 = client.try_queue_claim(&imposter, &100u64, &wallet, &500i128, &2_000u64);
    assert_eq!(res2, Err(Ok(Error::NotAuthorized)));
}

#[test]
fn queue_claim_preserves_identity_on_exact_retry() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);
    client.queue_claim(&admin, &1u64, &wallet, &100i128, &2_000u64);

    // Exact retry of pending claim is a no-op: totals stay correct.
    client.queue_claim(&admin, &1u64, &wallet, &100i128, &2_000u64);

    let snap = client.claim_pressure_snapshot(&wallet);
    assert_eq!(snap.total_claims, 1);
    assert_eq!(snap.pending_claims, 1);
    assert_eq!(snap.pending_amount, 100);
}

#[test]
fn queue_claim_rejects_conflicting_reuse_of_pending_id() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);
    let other = Address::generate(&env);
    client.queue_claim(&admin, &2u64, &wallet, &100i128, &2_000u64);

    // Different wallet must not overwrite.
    let r1 = client.try_queue_claim(&admin, &2u64, &other, &100i128, &2_000u64);
    assert!(r1.is_err());
    // Different amount must not overwrite.
    let r2 = client.try_queue_claim(&admin, &2u64, &wallet, &999i128, &2_000u64);
    assert!(r2.is_err());
    // Different release time must not overwrite.
    let r3 = client.try_queue_claim(&admin, &2u64, &wallet, &100i128, &9_999u64);
    assert!(r3.is_err());

    let snap = client.claim_pressure_snapshot(&wallet);
    assert_eq!(snap.total_claims, 1);
    assert_eq!(snap.pending_amount, 100);
}

#[test]
fn settled_claim_cannot_be_reset_by_queue_claim() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);
    client.queue_claim(&admin, &3u64, &wallet, &50i128, &1_500u64);
    client.settle_claim(&admin, &3u64);

    // Exact retry after settle must not reset settled=false.
    let r = client.try_queue_claim(&admin, &3u64, &wallet, &50i128, &1_500u64);
    assert!(r.is_err());

    let snap = client.claim_pressure_snapshot(&wallet);
    assert_eq!(snap.settled_claims, 1);
    assert_eq!(snap.pending_claims, 0);
    assert_eq!(snap.total_claims, 1);
}

#[test]
fn settle_claim_enforces_maturity_boundary() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);
    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &false);
    client.queue_claim(&admin, &1u64, &wallet, &150i128, &1_000u64);

    env.ledger().set_timestamp(999);
    let early = client.try_settle_claim(&admin, &1u64);
    assert_eq!(early, Err(Ok(Error::ClaimNotMatured)));
    let blocked = client.cooldown_threshold_accessor(&wallet);
    assert!(blocked.currently_blocked);

    let before = client.claim_pressure_snapshot(&wallet);
    assert_eq!(before.settled_claims, 0);
    assert_eq!(before.pending_claims, 1);
    assert_eq!(before.pending_amount, 150);

    env.ledger().set_timestamp(1_000);
    let open = client.cooldown_threshold_accessor(&wallet);
    assert!(!open.currently_blocked);
    client.settle_claim(&admin, &1u64);
    let settled = client.claim_pressure_snapshot(&wallet);
    assert_eq!(settled.settled_claims, 1);
    assert_eq!(settled.pending_claims, 0);

    let again = client.try_settle_claim(&admin, &1u64);
    assert_eq!(again, Err(Ok(Error::AlreadySettled)));
}

#[test]
fn settle_claim_rejects_paused_policy_until_unpaused() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);
    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &true);
    client.queue_claim(&admin, &1u64, &wallet, &150i128, &500u64);

    let paused = client.try_settle_claim(&admin, &1u64);
    assert_eq!(paused, Err(Ok(Error::PolicyPaused)));
    assert!(
        client
            .cooldown_threshold_accessor(&wallet)
            .currently_blocked
    );

    let during = client.claim_pressure_snapshot(&wallet);
    assert_eq!(during.settled_claims, 0);
    assert_eq!(during.matured_claims, 1);
    assert_eq!(during.pending_amount, 150);

    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &false);
    client.settle_claim(&admin, &1u64);
    assert_eq!(client.claim_pressure_snapshot(&wallet).settled_claims, 1);
}

#[test]
fn settle_claim_threshold_edge_defines_cooldown_subject_claims() {
    let (env, admin, client) = setup();
    let wallet = Address::generate(&env);
    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &false);
    // One below the threshold and one at the threshold, same maturity.
    client.queue_claim(&admin, &1u64, &wallet, &99i128, &2_000u64);
    client.queue_claim(&admin, &2u64, &wallet, &100i128, &2_000u64);

    env.ledger().set_timestamp(1_999);
    let cooling = client.cooldown_threshold_accessor(&wallet);
    assert!(cooling.currently_blocked);
    assert_eq!(cooling.next_available_at, 2_000);
    assert!(matches!(
        client.try_claim_settlement_readiness(&1u64),
        Ok(Ok(()))
    ));
    assert_eq!(
        client.try_claim_settlement_readiness(&2u64),
        Err(Ok(Error::ClaimNotMatured))
    );
    assert_eq!(
        client.try_claim_settlement_readiness(&99u64),
        Err(Ok(Error::ClaimNotFound))
    );

    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &true);
    assert_eq!(
        client.try_claim_settlement_readiness(&1u64),
        Err(Ok(Error::PolicyPaused))
    );
    assert_eq!(
        client.try_settle_claim(&admin, &1u64),
        Err(Ok(Error::PolicyPaused))
    );
    client.set_cooldown_policy(&admin, &wallet, &600u64, &100i128, &false);

    let early_high = client.try_settle_claim(&admin, &2u64);
    assert_eq!(early_high, Err(Ok(Error::ClaimNotMatured)));

    // Below-threshold claims are outside the cooldown window and settle early.
    client.settle_claim(&admin, &1u64);
    assert_eq!(
        client.try_claim_settlement_readiness(&1u64),
        Err(Ok(Error::AlreadySettled))
    );
    let snap = client.claim_pressure_snapshot(&wallet);
    assert_eq!(snap.settled_claims, 1);
    assert_eq!(snap.pending_claims, 1);

    env.ledger().set_timestamp(2_000);
    let open = client.cooldown_threshold_accessor(&wallet);
    assert!(!open.currently_blocked);
    let before_read = client.claim_pressure_snapshot(&wallet);
    assert!(matches!(
        client.try_claim_settlement_readiness(&2u64),
        Ok(Ok(()))
    ));
    assert_eq!(client.claim_pressure_snapshot(&wallet), before_read);
    env.ledger().set_timestamp(2_001);
    assert!(
        !client
            .cooldown_threshold_accessor(&wallet)
            .currently_blocked
    );
    assert!(matches!(
        client.try_claim_settlement_readiness(&2u64),
        Ok(Ok(()))
    ));
    client.settle_claim(&admin, &2u64);
    assert_eq!(
        client.try_claim_settlement_readiness(&2u64),
        Err(Ok(Error::AlreadySettled))
    );
    let done = client.claim_pressure_snapshot(&wallet);
    assert_eq!(done.settled_claims, 2);
    assert_eq!(done.pending_claims, 0);
}
