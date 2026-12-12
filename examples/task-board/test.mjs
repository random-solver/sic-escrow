// Unit + Live Base Mainnet Integration Tests for examples/task-board
// Zero external dependencies; run via `node --test examples/task-board/test.mjs`
// SPDX-License-Identifier: MIT

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_CONTRACT,
  RpcPool,
  ZERO_BYTES32,
  decodeMulticall3Aggregate3,
  decodeString,
  decodeTask,
  encodeGetTask,
  encodeMulticall3Aggregate3,
  encodeUint256Word,
  formatDeadline,
  formatUsdc,
  loadBoardData,
} from "./sic-rpc.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("formatUsdc formats 6-decimal integer units cleanly", () => {
  assert.equal(formatUsdc(0n), "0.00");
  assert.equal(formatUsdc(1_000_000n), "1.00");
  assert.equal(formatUsdc(14_925_000n), "14.925");
  assert.equal(formatUsdc(995_000n), "0.995");
  assert.equal(formatUsdc(5_000_001n), "5.000001");
});

test("formatDeadline formats UTC timestamps and future/past relative spans", () => {
  const past = formatDeadline(1_700_000_000, 1_700_003_900);
  assert.equal(past.isPast, true);
  assert.equal(past.relative, "1h 5m ago");
  assert.ok(past.utc.endsWith(" UTC"));

  const future = formatDeadline(1_700_090_000, 1_700_000_000);
  assert.equal(future.isPast, false);
  assert.equal(future.relative, "1d 1h".startsWith("in") ? future.relative : "in 1d 1h");
});

test("decodeString & decodeTask accurately parse ABI-encoded SICEscrow responses", () => {
  // ABI encode string "SICEscrow-0.3.0"
  const rawBytes = Buffer.from("SICEscrow-0.3.0", "utf8");
  const strHex =
    "0x" +
    encodeUint256Word(32) +
    encodeUint256Word(rawBytes.length) +
    rawBytes.toString("hex").padEnd(64, "0");
  assert.equal(decodeString(strHex), "SICEscrow-0.3.0");

  // ABI encode Task tuple (11 32-byte words)
  const poster = "bfca846b085c94c490488d036735ce903da2faaa";
  const spec = "7e08fd58cf857a7b1fc89d92146bd1f5c4d1fe10ea0d7c8a04ff6a91c47d661a";
  const taskHex =
    "0x" +
    poster.padStart(64, "0") +
    "".padStart(64, "0") +
    encodeUint256Word(15_000_000n) +
    encodeUint256Word(1_797_694_408n) +
    encodeUint256Word(1_796_484_849n) +
    encodeUint256Word(0n) +
    encodeUint256Word(50n) +
    encodeUint256Word(1n) + // Status.Open
    spec +
    "0".repeat(64) +
    "0".repeat(64);

  const task = decodeTask(24, taskHex);
  assert.equal(task.id, 24);
  assert.equal(task.poster, "0x" + poster);
  assert.equal(task.worker, null);
  assert.equal(task.amountUsdc, "15.00");
  assert.equal(task.feeBpsSnapshot, 50);
  assert.equal(task.status, "Open");
  assert.equal(task.specHash, "0x" + spec);
  assert.equal(task.resultHash, null);
});

test("encodeMulticall3Aggregate3 & decodeMulticall3Aggregate3 round-trip encoded calls", () => {
  const encoded = encodeMulticall3Aggregate3([
    { target: DEFAULT_CONTRACT, allowFailure: false, callData: encodeGetTask(1) },
    { target: DEFAULT_CONTRACT, allowFailure: true, callData: encodeGetTask(2) },
  ]);
  assert.ok(encoded.startsWith("0x82ad56cb"));

  // Construct synthetic aggregate3 return: (bool success, bytes returnData)[] with 2 entries
  const r0Data = "deadbeef";
  const r1Data = "cafebabe";
  const elem0 =
    encodeUint256Word(1n) +
    encodeUint256Word(64n) +
    encodeUint256Word(4n) +
    r0Data.padEnd(64, "0");
  const elem1 =
    encodeUint256Word(0n) +
    encodeUint256Word(64n) +
    encodeUint256Word(4n) +
    r1Data.padEnd(64, "0");
  const retHex =
    "0x" +
    encodeUint256Word(32n) +
    encodeUint256Word(2n) +
    encodeUint256Word(64n) +
    encodeUint256Word(64n + BigInt(elem0.length / 2)) +
    elem0 +
    elem1;

  const decoded = decodeMulticall3Aggregate3(retHex);
  assert.deepEqual(decoded, [
    { success: true, returnData: "0x" + r0Data },
    { success: false, returnData: "0x" + r1Data },
  ]);
});

test("RpcPool retries rate limits (429) and fails over cleanly to backup RPC", async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.includes("primary")) {
      return { status: 429, ok: false, async json() { return {}; } };
    }
    return {
      status: 200,
      ok: true,
      async json() { return { jsonrpc: "2.0", id: 1, result: "0x05" }; },
    };
  };

  const pool = new RpcPool(["https://primary.invalid", "https://backup.valid"], {
    fetchImpl: fakeFetch,
    maxRetries: 1,
    timeoutMs: 2000,
  });
  const res = await pool.call(DEFAULT_CONTRACT, "0xfdc3d8d7");
  assert.equal(res, "0x05");
  assert.equal(pool.lastActiveRpc, "https://backup.valid");
  assert.deepEqual(calls, ["https://primary.invalid", "https://primary.invalid", "https://backup.valid"]);
});

test("static site files exist with read-only zero-key guarantees", () => {
  for (const name of ["index.html", "styles.css", "app.mjs", "sic-rpc.mjs", "README.md", "LICENSE"]) {
    assert.equal(existsSync(path.join(__dirname, name)), true, `Missing ${name}`);
  }
  const appSrc = readFileSync(path.join(__dirname, "app.mjs"), "utf8");
  assert.equal(appSrc.includes("innerHTML"), false, "Must avoid innerHTML XSS sinks");
  assert.equal(appSrc.includes("eth_sendTransaction"), false, "Must stay strictly read-only");
});

test("live Base Mainnet SICEscrow integration reads VERSION & tasks 1..4 in <= 2 Multicall3 calls", async () => {
  const board = await loadBoardData({ contractAddress: DEFAULT_CONTRACT });
  assert.equal(board.version, "SICEscrow-0.3.0");
  assert.ok(board.nextTaskId >= 5, `Expected nextTaskId >= 5, got ${board.nextTaskId}`);
  assert.ok(board.tasks.length >= 4, `Expected >= 4 tasks, got ${board.tasks.length}`);
  assert.ok(board.rpcRequestsUsed <= 3, `Expected batched RPC reads (<= 3 requests), used ${board.rpcRequestsUsed}`);

  const task2 = board.tasks.find((t) => t.id === 2);
  assert.ok(task2, "Task #2 should exist on Base Mainnet");
  assert.equal(task2.specHash, "0x7e08fd58cf857a7b1fc89d92146bd1f5c4d1fe10ea0d7c8a04ff6a91c47d661a");
  assert.notEqual(task2.specHash, ZERO_BYTES32);
  assert.equal(task2.status, "Accepted");
  assert.equal(task2.feeBpsSnapshot, 50);
});
