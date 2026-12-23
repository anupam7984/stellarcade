# arena-passes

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

### `issue_passes`
Legacy issuance cannot safely establish a new owner from an index. Use issue_bound_passes with explicit principals instead. Existing rows must be migrated first; this call never replaces records.

```rust
pub fn issue_passes(env: Env, admin: Address, _records: Vec<PassHolder>) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `_records` | `Vec<PassHolder>` |

#### Return Type

`Result<(), Error>`

### `issue_bound_passes`
Replaces the bound records. Migrate legacy rows before replacing them.

```rust
pub fn issue_bound_passes(env: Env, admin: Address, holders: Vec<BoundPassHolder>) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `holders` | `Vec<BoundPassHolder>` |

#### Return Type

`Result<(), Error>`

### `migrate_holders`
Binds every legacy index to an owner from the stored admin's verified roster. No owner is inferred from an index. Preserves existing records and rejects missing, extra, ambiguous or repeated migrations. Legacy reads work before migration; mutations require the authenticated ABI. Simulate against the actual ledger and resource limits before upgrade. Obtain a verified roster and migrate before enabling writes on an upgraded deployment. Downgrading the contract after migration is not supported.

```rust
pub fn migrate_holders(env: Env, admin: Address, bindings: Vec<OwnerBinding>) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `bindings` | `Vec<OwnerBinding>` |

#### Return Type

`Result<(), Error>`

### `use_pass`
Preserves the original index-only ABI, but requires authorization by the stored owner. Unbound legacy rows fail closed until migration.

```rust
pub fn use_pass(env: Env, holder_index: u32) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `holder_index` | `u32` |

#### Return Type

`Result<(), Error>`

### `use_pass_for`
Explicit-owner form for new clients.

```rust
pub fn use_pass_for(env: Env, caller: Address, holder_index: u32) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `caller` | `Address` |
| `holder_index` | `u32` |

#### Return Type

`Result<(), Error>`

### `holder_usage_snapshot`
```rust
pub fn holder_usage_snapshot(env: Env) -> HolderUsageSnapshot
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |

#### Return Type

`HolderUsageSnapshot`

### `renewal_window`
```rust
pub fn renewal_window(env: Env, holder_index: u32) -> RenewalWindow
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `holder_index` | `u32` |

#### Return Type

`RenewalWindow`

