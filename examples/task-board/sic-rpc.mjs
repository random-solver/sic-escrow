// SICEscrow Read-Only Base Mainnet Client, Pure-JS ABI Codec & Multicall3 Batcher
// Zero external dependencies; works identically in browsers and Node >= 20.
// SPDX-License-Identifier: MIT

export const DEFAULT_CONTRACT = "0x6a156bb17046cb941b79ac7691b242163f98a472";
export const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const BASESCAN_BASE_URL = "https://basescan.org";

export const DEFAULT_RPCS = [
  "https://mainnet.base.org",
  "https://1rpc.io/base",
  "https://base-rpc.publicnode.com",
  "https://base.llamarpc.com",
];

export const STATUS_NAMES = [
  "None",
  "Open",
  "Assigned",
  "Submitted",
  "Disputed",
  "Accepted",
  "Refunded",
  "Resolved",
  "Cancelled",
];

export const SELECTORS = Object.freeze({
  VERSION: "0xffa1ad74",
  nextTaskId: "0xfdc3d8d7",
  totalEscrowed: "0xf9168231",
  feeBps: "0x24a9d853",
  getTask: "0x1d65e77e",
  aggregate3: "0x82ad56cb",
});

export const EVENT_TOPICS = Object.freeze({
  TaskPosted: "0x07de8ee6900cae3cc430b65d983b76e725019e9352ace666ad09cfbafe5c0c96",
  TaskAccepted: "0x47d03e85dde0d36e332c724240e4535e12d93354a8b9d5dd8086d790405bcaeb",
  TaskFinalized: "0xa872bbf110cdadbd1aafd92f17e9d3d92608b2519a3a669259b046ee74d9ab70",
  DisputeResolved: "0xde66ed077e4f6341006bd3226d98f7762e924e96ec386f177eb4c73601969b32",
  TaskRefunded: "0x098446306d18a8ba797caf5ad3be836bc7fadb0fa82d207e934992497bdeaf61",
  TaskCancelled: "0x06f63d695245e4cf8f0b7aae0b8da95876a4b173ba8d0d4466cc83c357dda3a8",
});

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
export const ZERO_BYTES32 = "0x" + "00".repeat(32);

export function strip0x(hex) {
  const s = String(hex ?? "").trim();
  return s.startsWith("0x") || s.startsWith("0X") ? s.slice(2) : s;
}

export function padWord(hexWithoutPrefix) {
  return hexWithoutPrefix.toLowerCase().padStart(64, "0");
}

export function encodeUint256Word(value) {
  const n = BigInt(value);
  if (n < 0n) throw new RangeError("uint256 cannot be negative");
  return n.toString(16).padStart(64, "0");
}

export function encodeGetTask(taskId) {
  return SELECTORS.getTask + encodeUint256Word(taskId);
}

export function decodeWord(hex, index) {
  const clean = strip0x(hex);
  const start = index * 64;
  if (clean.length < start + 64) {
    throw new Error(`ABI payload too short for word ${index}`);
  }
  return clean.slice(start, start + 64);
}

export function decodeUint256(hex, index = 0) {
  return BigInt("0x" + decodeWord(hex, index));
}

export function decodeAddress(hex, index = 0) {
  return "0x" + decodeWord(hex, index).slice(24).toLowerCase();
}

export function decodeBytes32(hex, index = 0) {
  return "0x" + decodeWord(hex, index).toLowerCase();
}

export function decodeString(hex) {
  const clean = strip0x(hex);
  if (clean.length < 128) {
    throw new Error("Invalid ABI string payload");
  }
  const offsetBytes = Number(BigInt("0x" + clean.slice(0, 64)));
  const lenWordIdx = Math.floor(offsetBytes / 32);
  const len = Number(decodeUint256(clean, lenWordIdx));
  const dataStart = (lenWordIdx + 1) * 64;
  const dataHex = clean.slice(dataStart, dataStart + len * 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = parseInt(dataHex.slice(i * 2, i * 2 + 2), 16);
  }
  return new TextDecoder().decode(bytes);
}

export function formatUsdc(rawAmount) {
  const raw = BigInt(rawAmount ?? 0n);
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const whole = abs / 1_000_000n;
  const frac = abs % 1_000_000n;
  let fracStr = frac.toString().padStart(6, "0").replace(/0+$/, "");
  if (fracStr.length < 2) {
    fracStr = fracStr.padEnd(2, "0");
  }
  return `${negative ? "-" : ""}${whole.toString()}.${fracStr}`;
}

export function formatDeadline(unixSeconds, nowSeconds = Math.floor(Date.now() / 1000)) {
  const ts = Number(unixSeconds);
  if (!Number.isFinite(ts) || ts <= 0) {
    return { utc: "—", relative: "—", isPast: false };
  }
  const utc = new Date(ts * 1000).toISOString().replace(".000Z", " UTC").replace("T", " ");
  const diff = ts - nowSeconds;
  const isPast = diff < 0;
  const abs = Math.abs(diff);

  let unit;
  if (abs < 60) {
    unit = `${abs}s`;
  } else if (abs < 3600) {
    unit = `${Math.floor(abs / 60)}m`;
  } else if (abs < 86400) {
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    unit = m > 0 ? `${h}h ${m}m` : `${h}h`;
  } else {
    const d = Math.floor(abs / 86400);
    const h = Math.floor((abs % 86400) / 3600);
    unit = h > 0 ? `${d}d ${h}h` : `${d}d`;
  }
  return {
    utc,
    relative: isPast ? `${unit} ago` : `in ${unit}`,
    isPast,
  };
}

export function decodeTask(taskId, hex) {
  const clean = strip0x(hex);
  if (clean.length < 11 * 64) {
    throw new Error(`getTask(${taskId}) payload too short`);
  }
  const poster = decodeAddress(clean, 0);
  const worker = decodeAddress(clean, 1);
  const amountRaw = decodeUint256(clean, 2);
  const deadline = Number(decodeUint256(clean, 3));
  const postedAt = Number(decodeUint256(clean, 4));
  const submittedAt = Number(decodeUint256(clean, 5));
  const feeBpsSnapshot = Number(decodeUint256(clean, 6));
  const statusCode = Number(decodeUint256(clean, 7));
  const status = STATUS_NAMES[statusCode] || `Unknown(${statusCode})`;
  const specHash = decodeBytes32(clean, 8);
  const resultHash = decodeBytes32(clean, 9);
  const disputeReasonHash = decodeBytes32(clean, 10);

  return {
    id: Number(taskId),
    poster,
    worker: worker === ZERO_ADDRESS ? null : worker,
    amountRaw,
    amountUsdc: formatUsdc(amountRaw),
    deadline,
    postedAt,
    submittedAt,
    feeBpsSnapshot,
    statusCode,
    status,
    specHash,
    resultHash: resultHash === ZERO_BYTES32 ? null : resultHash,
    disputeReasonHash: disputeReasonHash === ZERO_BYTES32 ? null : disputeReasonHash,
  };
}

/**
 * ABI-encode Multicall3 `aggregate3((address target,bool allowFailure,bytes callData)[])`.
 */
export function encodeMulticall3Aggregate3(calls) {
  const n = calls.length;
  const parts = [
    SELECTORS.aggregate3,
    encodeUint256Word(32), // offset to dynamic array
    encodeUint256Word(n),
  ];

  const encodedItems = calls.map((c) => {
    const target = strip0x(c.target).toLowerCase().padStart(64, "0");
    const allowFailure = encodeUint256Word(c.allowFailure ? 1n : 0n);
    const bytesHex = strip0x(c.callData).toLowerCase();
    const byteLen = bytesHex.length / 2;
    const paddedHex = bytesHex.padEnd(Math.ceil(bytesHex.length / 64) * 64, "0");
    return (
      target +
      allowFailure +
      encodeUint256Word(96) + // bytes offset inside Call3 tuple
      encodeUint256Word(byteLen) +
      paddedHex
    );
  });

  // Offsets to each Call3 element relative to start of array elements
  let cursor = n * 32;
  for (const item of encodedItems) {
    parts.push(encodeUint256Word(cursor));
    cursor += item.length / 2;
  }
  for (const item of encodedItems) {
    parts.push(item);
  }
  return parts.join("");
}

/**
 * Decode Multicall3 `aggregate3` return value: `(bool success, bytes returnData)[]`.
 */
export function decodeMulticall3Aggregate3(hex) {
  const clean = strip0x(hex);
  if (clean.length < 128) {
    throw new Error("Multicall3 response too short");
  }
  const arrOffsetWords = Number(decodeUint256(clean, 0)) / 32;
  const count = Number(decodeUint256(clean, arrOffsetWords));
  const elementsStartChar = (arrOffsetWords + 1) * 64;
  const results = [];

  for (let i = 0; i < count; i++) {
    const relOffsetBytes = Number(
      BigInt("0x" + clean.slice(elementsStartChar + i * 64, elementsStartChar + (i + 1) * 64))
    );
    const elemStartChar = elementsStartChar + relOffsetBytes * 2;
    const success = BigInt("0x" + clean.slice(elemStartChar, elemStartChar + 64)) !== 0n;
    const dataOffsetBytes = Number(BigInt("0x" + clean.slice(elemStartChar + 64, elemStartChar + 128)));
    const dataLenStart = elemStartChar + dataOffsetBytes * 2;
    const byteLen = Number(BigInt("0x" + clean.slice(dataLenStart, dataLenStart + 64)));
    const dataHex = clean.slice(dataLenStart + 64, dataLenStart + 64 + byteLen * 2);
    results.push({ success, returnData: "0x" + dataHex });
  }
  return results;
}

export class RpcPool {
  constructor(urls = DEFAULT_RPCS, { fetchImpl = globalThis.fetch, timeoutMs = 9000, maxRetries = 2 } = {}) {
    const clean = (Array.isArray(urls) ? urls : [urls])
      .map((u) => String(u || "").trim())
      .filter((u) => u.startsWith("https://") || u.startsWith("http://"));
    if (!clean.length) {
      throw new Error("At least one valid http(s) RPC URL is required");
    }
    this.urls = [...new Set(clean)];
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.requestCount = 0;
    this.lastActiveRpc = null;
  }

  async send(payload) {
    const errors = [];
    for (const url of this.urls) {
      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        this.requestCount += 1;
        try {
          const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
          let res;
          try {
            res = await this.fetchImpl(url, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
              signal: controller ? controller.signal : undefined,
            });
          } finally {
            if (timer) clearTimeout(timer);
          }

          if (res.status === 429 || res.status >= 500) {
            throw new Error(`HTTP ${res.status}`);
          }
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const json = await res.json();
          if (Array.isArray(json)) {
            const firstErr = json.find((entry) => entry && entry.error);
            if (firstErr) throw new Error(firstErr.error.message || "JSON-RPC batch error");
            this.lastActiveRpc = url;
            return json;
          }
          if (json.error) {
            throw new Error(json.error.message || `RPC error ${json.error.code || ""}`.trim());
          }
          this.lastActiveRpc = url;
          return json.result;
        } catch (err) {
          errors.push(`${url} (#${attempt + 1}): ${err?.message || String(err)}`);
          if (attempt < this.maxRetries) {
            await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
          }
        }
      }
    }
    throw new Error(`All Base RPC endpoints failed — ${errors.slice(0, 4).join("; ")}`);
  }

  async call(to, data) {
    return this.send({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_call",
      params: [{ to, data }, "latest"],
    });
  }

  async multicall3(calls) {
    const calldata = encodeMulticall3Aggregate3(calls);
    const raw = await this.call(MULTICALL3_ADDRESS, calldata);
    return decodeMulticall3Aggregate3(raw);
  }
}

/**
 * Fetch SICEscrow metadata and all tasks cleanly using batched Multicall3 calls
 * (with automatic JSON-RPC batch fallback if Multicall3 is unavailable).
 */
export async function loadBoardData({
  contractAddress = DEFAULT_CONTRACT,
  rpcUrls = DEFAULT_RPCS,
  rpcPool = null,
  chunkSize = 50,
} = {}) {
  const contract = String(contractAddress || DEFAULT_CONTRACT).trim().toLowerCase();
  const pool = rpcPool || new RpcPool(rpcUrls);

  // Batch #1: read contract metadata in 1 Multicall3 call (4 view calls -> 1 RPC HTTP request)
  let version = "SICEscrow-0.3.0";
  let nextTaskId = 1;
  let totalEscrowedRaw = 0n;
  let feeBps = 50;

  try {
    const metaResults = await pool.multicall3([
      { target: contract, allowFailure: false, callData: SELECTORS.VERSION },
      { target: contract, allowFailure: false, callData: SELECTORS.nextTaskId },
      { target: contract, allowFailure: false, callData: SELECTORS.totalEscrowed },
      { target: contract, allowFailure: false, callData: SELECTORS.feeBps },
    ]);
    version = decodeString(metaResults[0].returnData);
    nextTaskId = Number(decodeUint256(metaResults[1].returnData));
    totalEscrowedRaw = decodeUint256(metaResults[2].returnData);
    feeBps = Number(decodeUint256(metaResults[3].returnData));
  } catch {
    // Fallback to single JSON-RPC batch if a custom RPC lacks Multicall3
    const batch = await pool.send([
      { jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: contract, data: SELECTORS.VERSION }, "latest"] },
      { jsonrpc: "2.0", id: 2, method: "eth_call", params: [{ to: contract, data: SELECTORS.nextTaskId }, "latest"] },
      { jsonrpc: "2.0", id: 3, method: "eth_call", params: [{ to: contract, data: SELECTORS.totalEscrowed }, "latest"] },
      { jsonrpc: "2.0", id: 4, method: "eth_call", params: [{ to: contract, data: SELECTORS.feeBps }, "latest"] },
    ]);
    const byId = Object.fromEntries(batch.map((r) => [r.id, r.result]));
    version = decodeString(byId[1]);
    nextTaskId = Number(decodeUint256(byId[2]));
    totalEscrowedRaw = decodeUint256(byId[3]);
    feeBps = Number(decodeUint256(byId[4]));
  }

  const totalTasks = Math.max(0, nextTaskId - 1);
  const tasks = [];

  for (let startId = 1; startId <= totalTasks; startId += chunkSize) {
    const endId = Math.min(totalTasks, startId + chunkSize - 1);
    const ids = [];
    for (let id = startId; id <= endId; id++) ids.push(id);

    try {
      const mcRes = await pool.multicall3(
        ids.map((id) => ({ target: contract, allowFailure: true, callData: encodeGetTask(id) }))
      );
      for (let i = 0; i < ids.length; i++) {
        if (mcRes[i].success) {
          tasks.push(decodeTask(ids[i], mcRes[i].returnData));
        }
      }
    } catch {
      const batchRes = await pool.send(
        ids.map((id, idx) => ({
          jsonrpc: "2.0",
          id: idx + 1,
          method: "eth_call",
          params: [{ to: contract, data: encodeGetTask(id) }, "latest"],
        }))
      );
      batchRes.sort((a, b) => a.id - b.id);
      for (let i = 0; i < ids.length; i++) {
        if (batchRes[i]?.result) {
          tasks.push(decodeTask(ids[i], batchRes[i].result));
        }
      }
    }
  }

  return {
    contractAddress: contract,
    version,
    nextTaskId,
    totalTasks,
    totalEscrowedRaw,
    totalEscrowedUsdc: formatUsdc(totalEscrowedRaw),
    feeBps,
    activeRpc: pool.lastActiveRpc,
    rpcRequestsUsed: pool.requestCount,
    tasks,
  };
}

/**
 * Best-effort optional event enrichment using bounded `eth_getLogs` windows
 * around each task's `postedAt` timestamp (Base ~2s/block). Safe when public RPCs
 * cap log block spans — returns partial results + clear warning without failing.
 */
export async function enrichTasksFromLogs({
  contractAddress = DEFAULT_CONTRACT,
  tasks = [],
  rpcPool,
  windowBlocks = 40,
} = {}) {
  if (!rpcPool || !tasks.length) {
    return { enriched: new Map(), warnings: [] };
  }
  const contract = String(contractAddress).trim().toLowerCase();
  const latestBlock = await rpcPool.send({
    jsonrpc: "2.0",
    id: 100,
    method: "eth_getBlockByNumber",
    params: ["latest", false],
  });
  const latestNum = Number(BigInt(latestBlock.number));
  const latestTs = Number(BigInt(latestBlock.timestamp));

  // Cluster unique postedAt timestamps within 40-block (~80s) windows
  const windows = [];
  for (const t of tasks) {
    if (!t.postedAt || t.postedAt > latestTs) continue;
    const estBlock = Math.max(0, latestNum - Math.floor((latestTs - t.postedAt) / 2));
    if (!windows.some((w) => estBlock >= w.from && estBlock <= w.to)) {
      windows.push({
        from: Math.max(0, estBlock - Math.floor(windowBlocks / 2)),
        to: Math.min(latestNum, estBlock + Math.floor(windowBlocks / 2)),
      });
    }
  }

  const enriched = new Map();
  const warnings = [];
  const topicsFilter = [[EVENT_TOPICS.TaskPosted, EVENT_TOPICS.TaskAccepted, EVENT_TOPICS.TaskFinalized]];

  for (const w of windows) {
    try {
      const logs = await rpcPool.send({
        jsonrpc: "2.0",
        id: 101,
        method: "eth_getLogs",
        params: [
          {
            address: contract,
            fromBlock: "0x" + w.from.toString(16),
            toBlock: "0x" + w.to.toString(16),
            topics: topicsFilter,
          },
        ],
      });
      for (const lg of logs || []) {
        const topic0 = String(lg.topics?.[0] || "").toLowerCase();
        const tid = Number(BigInt(lg.topics?.[1] || "0x0"));
        if (!tid) continue;
        const entry = enriched.get(tid) || {};
        if (topic0 === EVENT_TOPICS.TaskPosted) {
          entry.postedAmountRaw = decodeUint256(lg.data, 0);
          entry.postedAmountUsdc = formatUsdc(entry.postedAmountRaw);
          entry.postTxHash = lg.transactionHash;
        } else if (topic0 === EVENT_TOPICS.TaskAccepted || topic0 === EVENT_TOPICS.TaskFinalized) {
          entry.workerNetRaw = decodeUint256(lg.data, 0);
          entry.workerNetUsdc = formatUsdc(entry.workerNetRaw);
          entry.feeRaw = decodeUint256(lg.data, 1);
          entry.feeUsdc = formatUsdc(entry.feeRaw);
          entry.settlementTxHash = lg.transactionHash;
        }
        enriched.set(tid, entry);
      }
    } catch (err) {
      warnings.push(`Log window ${w.from}-${w.to}: ${err?.message || String(err)}`);
    }
  }

  return { enriched, warnings };
}
