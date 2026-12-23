# merch-redemption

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

### `claim_window_snapshot`
Returns a structured claim-window snapshot for one merch item.  Empty/missing behavior: - Unknown or not-yet-configured `item_id` returns `configured = false` and zero-value fields.

```rust
pub fn claim_window_snapshot(env: Env, item_id: Symbol) -> ClaimWindowSnapshot
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `item_id` | `Symbol` |

#### Return Type

`ClaimWindowSnapshot`

### `stock_pressure`
Returns stock pressure for one merch item using tracked claim-window aggregates.  Zero-value conventions: - Unknown or not-yet-configured `item_id` returns `configured = false`, `pressure_bps = 0`, and `pressure_level = None`. - `pressure_bps` is always clamped to `0..=10000`.

```rust
pub fn stock_pressure(env: Env, item_id: Symbol) -> StockPressure
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `item_id` | `Symbol` |

#### Return Type

`StockPressure`

### `configure_claim_window`
Configures the stock and claim window for one merch item. `admin` must be the address stored by `init` and must authorize the call; an uninitialized contract rejects everyone. Reconfiguring an item resets its claimed counter. `total_available` is an on-chain stock counter only — it is not an off-chain delivery or fulfillment guarantee. Errors: `NotAuthorized` when the caller is not the stored admin, `InvalidWindow` when `end_time` is nonzero and earlier than `start_time`, or when `total_available` is zero.

```rust
pub fn configure_claim_window(env: Env, admin: Address, item_id: Symbol, start_time: u64, end_time: u64, total_available: u32) -> Result<ClaimWindowState, Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `admin` | `Address` |
| `item_id` | `Symbol` |
| `start_time` | `u64` |
| `end_time` | `u64` |
| `total_available` | `u32` |

#### Return Type

`Result<ClaimWindowState, Error>`

### `record_claim`
Records a claim of `quantity` units against `item_id`'s stock for `claimer`, who must authorize the call. Stock, quantity and time boundaries are enforced with an atomic counter: the claim fails with `NotConfigured`, `InvalidQuantity`, `ClaimWindowClosed` or `InsufficientStock` and leaves stock untouched. Recording a claim is an on-chain reservation only — it is not an off-chain delivery or fulfillment guarantee.

```rust
pub fn record_claim(env: Env, claimer: Address, item_id: Symbol, quantity: u32) -> Result<ClaimWindowState, Error>
```

#### Parameters

| Name | Type |
|------|------|
| `env` | `Env` |
| `claimer` | `Address` |
| `item_id` | `Symbol` |
| `quantity` | `u32` |

#### Return Type

`Result<ClaimWindowState, Error>`

