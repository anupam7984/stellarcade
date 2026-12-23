# wallet-claims-v2

## Public Methods

### `init`
```rust
pub fn init(env: Env, admin: Address) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |

#### Return Type

`Result<(), Error>`

### `set_cooldown_policy`
```rust
pub fn set_cooldown_policy(env: Env, admin: Address, wallet: Address, cooldown_seconds: u64, threshold_amount: i128, paused: bool) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `wallet` | `Address` |
| `cooldown_seconds` | `u64` |
| `threshold_amount` | `i128` |
| `paused` | `bool` |

#### Return Type

`Result<(), Error>`

### `queue_claim`
```rust
pub fn queue_claim(env: Env, admin: Address, claim_id: u64, wallet: Address, amount: i128, available_after: u64) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `claim_id` | `u64` |
| `wallet` | `Address` |
| `amount` | `i128` |
| `available_after` | `u64` |

#### Return Type

`Result<(), Error>`

### `settle_claim`
```rust
pub fn settle_claim(env: Env, admin: Address, claim_id: u64) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `claim_id` | `u64` |

#### Return Type

`Result<(), Error>`

### `claim_settlement_readiness`
Checks the claim-specific settlement rules without changing storage. An eligible claim still requires the stored administrator to settle it. Returns the same state/policy error as settlement would for that claim.

```rust
pub fn claim_settlement_readiness(env: Env, claim_id: u64) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `claim_id` | `u64` |

#### Return Type

`Result<(), Error>`

### `claim_pressure_snapshot`
```rust
pub fn claim_pressure_snapshot(env: Env, wallet: Address) -> ClaimPressureSnapshot
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `wallet` | `Address` |

#### Return Type

`ClaimPressureSnapshot`

### `cooldown_threshold_accessor`
Reports the wallet's aggregate cooldown window. `currently_blocked` means the policy is paused or some qualifying claim is cooling; an individual claim may still be ready. Use `claim_settlement_readiness` for a specific claim.

```rust
pub fn cooldown_threshold_accessor(env: Env, wallet: Address) -> CooldownThresholdAccessor
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `wallet` | `Address` |

#### Return Type

`CooldownThresholdAccessor`

