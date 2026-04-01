# rspack-wasm-tsfn-repro

Minimal pure-`rspack` reproduction for a flaky WASM binding crash in same-process repeated builds.

This repo intentionally does not depend on `rstest`. It only uses `@rspack/core` programmatically.

## Environment

- Node.js: `^20.19.0 || >=22.12.0`
- Package manager: `pnpm`
- OS used while reproducing: Linux x64

## Install

```bash
pnpm install
```

## Reproduce

### Option A: use published `@rspack/core`

Force the WASM binding and run repeated builds in the same process:

```bash
NAPI_RS_FORCE_WASI=1 pnpm run repro
```

This runs:

```bash
node ./repro.cjs --iterations 500
```

This mode is convenient for sharing, but flake frequency depends on the exact package version and environment.

### Option B: use a local rspack checkout

This is the path used while minimizing the original flake.

1. Build JS in a local rspack checkout.

```bash
cd /path/to/rspack
pnpm install
pnpm run build:js
```

2. Run this repro repo against that checkout.

```bash
cd /path/to/rspack-wasm-tsfn-repro
RSPACK_PATH=/path/to/rspack/packages/rspack NAPI_RS_FORCE_WASI=1 node ./repro.cjs --iterations 500
```

The script will print which rspack source it loaded at startup.

On the machine used to minimize this case, failures typically show up after a few hundred iterations with errors such as:

- `RecvError`
- `Invalid atomic access index`
- `memory access out of bounds`
- buffer offset / `RangeError` from `@emnapi/core`

One verified local run against a built rspack checkout failed at `225/600` with:

```text
worker (tid = 44) sent an error! memory access out of bounds
Error [RuntimeError]: memory access out of bounds
```

## Extra

Single build smoke test:

```bash
NAPI_RS_FORCE_WASI=1 pnpm run smoke
```

Loop with explicit GC after each close:

```bash
NAPI_RS_FORCE_WASI=1 pnpm run repro:gc
```

That GC variant is useful for comparing behavior, but the primary repro is `pnpm run repro`.
