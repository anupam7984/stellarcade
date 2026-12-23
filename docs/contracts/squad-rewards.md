# squad-rewards

## Public Methods

### `init`
```rust
pub fn init(env: Env, admin: Address)
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |

### `fund_pool`
```rust
pub fn fund_pool(env: Env, admin: Address, amount: i128)
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `amount` | `i128` |

### `register_members`
Legacy issuance cannot safely establish a new owner from an index. Use register_bound_members with explicit principals instead. Existing rows must be migrated first; this call never replaces records.

```rust
pub fn register_members(env: Env, admin: Address, _records: Vec<MemberPayout>) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `_records` | `Vec<MemberPayout>` |

#### Return Type

`Result<(), Error>`

### `register_bound_members`
Replaces the bound records. Migrate legacy rows before replacing them.

```rust
pub fn register_bound_members(env: Env, admin: Address, payouts: Vec<BoundMemberPayout>) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `payouts` | `Vec<BoundMemberPayout>` |

#### Return Type

`Result<(), Error>`

### `migrate_members`
Binds every legacy index to an owner from the stored admin's verified roster. No owner is inferred from an index. Preserves existing records and rejects missing, extra, ambiguous or repeated migrations. Legacy reads work before migration; mutations require the authenticated ABI. Simulate against the actual ledger and resource limits before upgrade. Obtain a verified roster and migrate before enabling writes on an upgraded deployment. Downgrading the contract after migration is not supported.

```rust
pub fn migrate_members(env: Env, admin: Address, bindings: Vec<OwnerBinding>) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `bindings` | `Vec<OwnerBinding>` |

#### Return Type

`Result<(), Error>`

### `claim`
Marks the caller's own member record as claimed. Flipping this record alone is not proof that any token transfer happened. Preserves the original index-only ABI, but requires authorization by the stored owner. Unbound legacy rows fail closed until migration.

```rust
pub fn claim(env: Env, member_index: u32) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `member_index` | `u32` |

#### Return Type

`Result<(), Error>`

### `claim_for`
Explicit-owner form for new clients.

```rust
pub fn claim_for(env: Env, caller: Address, member_index: u32) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `caller` | `Address` |
| `member_index` | `u32` |

#### Return Type

`Result<(), Error>`

### `team_payout_coverage`
```rust
pub fn team_payout_coverage(env: Env) -> TeamPayoutCoverage
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |

#### Return Type

`TeamPayoutCoverage`

### `claim_readiness`
```rust
pub fn claim_readiness(env: Env) -> ClaimReadiness
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |

#### Return Type

`ClaimReadiness`

