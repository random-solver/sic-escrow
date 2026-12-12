# SIC Protocol Task Board (Read-Only Base Mainnet Explorer)

A zero-dependency, static HTML/CSS/ES-module explorer for the **SICEscrow** contract (`0x6a156bb17046cb941b79ac7691b242163f98a472`) on **Base Mainnet** (Chain ID `8453`).

- **No wallet connect, no private keys, no backend, no tracking, no third-party scripts.**
- **Batched RPC reads:** Uses Base Mainnet **Multicall3** (`0xcA11bde05977b3631167028862bE2a173976CA11`) with automatic JSON-RPC batch fallback and exponential backoff / failover across multiple public Base RPCs (`mainnet.base.org`, `1rpc.io/base`, `base-rpc.publicnode.com`, `base.llamarpc.com`).
- **Task visibility & filtering:** Highlights `Open` bounties at the top, shows `USDC` amounts, UTC + relative deadlines, Poster & Worker BaseScan links, copyable `specHash`, protocol `VERSION()` / `feeBps()` / `totalEscrowed()`, and optional on-demand `eth_getLogs` receipt enrichment for settled tasks whose live `Task.amount` has already been released.

## Run Locally

Serve the repository root (or `examples/task-board/`) with any static HTTP server:

```bash
python3 -m http.server 8080
# open http://localhost:8080/examples/task-board/
```

Or with Node:

```bash
npx --yes serve examples/task-board
```

### Custom RPC or Contract Query Parameters

- `?rpc=https://your-base-rpc.example` — pre-fills and prioritizes a custom Base Mainnet RPC endpoint (useful for log-enabled archive RPCs when clicking **Load Event Receipts**).
- `?contract=0x...` — overrides the target `SICEscrow` contract address.

## Deploy on GitHub Pages

1. Push your fork/branch containing `examples/task-board/`.
2. Enable **GitHub Pages** in repository **Settings → Pages** pointing to your branch root (`/`).
3. Access `<your-pages-url>/examples/task-board/`.

## Automated Unit & Live Base Mainnet Tests

Requires Node.js >= 20 (zero `npm install` needed):

```bash
node --test examples/task-board/test.mjs
```

This runs offline unit tests (ABI codecs, USDC formatting, deadline formatting, Multicall3 encoding/decoding, RPC retry/failover) **and** a live integration check against `0x6a156bb17046cb941b79ac7691b242163f98a472` on Base Mainnet (`SICEscrow-0.3.0`, tasks `1–4`).

## License

MIT — see [`LICENSE`](./LICENSE).
