# profile-perks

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

### `set_catalog`
Replaces the stored perk catalog. Requires the stored admin. Invalid catalogs (zero or duplicate perk IDs, non-increasing thresholds) are rejected and the previous catalog stays active; replacing a catalog never changes stored user points.

```rust
pub fn set_catalog(env: Env, admin: Address, catalog: PerkCatalog) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `catalog` | `PerkCatalog` |

#### Return Type

`Result<(), Error>`

### `set_user_points`
Sets the stored point balance for a user. Requires the stored admin.

```rust
pub fn set_user_points(env: Env, admin: Address, user: Address, points: u32) -> Result<(), Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `user` | `Address` |
| `points` | `u32` |

#### Return Type

`Result<(), Error>`

### `active_perk_summary`
Returns the currently active perk summary for a user profile.  Empty/missing behavior: - Not-yet-configured catalogs return `configured = false` with zero-value fields. - Unknown users default to `points = 0`.

```rust
pub fn active_perk_summary(env: Env, user: Address) -> ActivePerkSummary
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `user` | `Address` |

#### Return Type

`ActivePerkSummary`

### `active_perk_snapshot`
Backwards-compatible alias for the active perk snapshot accessor.

```rust
pub fn active_perk_snapshot(env: Env, user: Address) -> ActivePerkSummary
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `user` | `Address` |

#### Return Type

`ActivePerkSummary`

### `unlock_gap`
Returns unlock-gap info for the next perk in the active catalog.  Zero-value conventions: - Not-yet-configured catalogs return `configured = false`. - If all perks are unlocked, `points_to_unlock = 0` and `all_perks_unlocked = true`.

```rust
pub fn unlock_gap(env: Env, user: Address) -> UnlockGapSnapshot
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `user` | `Address` |

#### Return Type

`UnlockGapSnapshot`

### `expiration_gap`
Backwards-compatible alias for the next-perk gap accessor.

```rust
pub fn expiration_gap(env: Env, user: Address) -> UnlockGapSnapshot
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `user` | `Address` |

#### Return Type

`UnlockGapSnapshot`

