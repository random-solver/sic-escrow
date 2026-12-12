import {
  BASESCAN_BASE_URL,
  DEFAULT_CONTRACT,
  DEFAULT_RPCS,
  RpcPool,
  STATUS_NAMES,
  enrichTasksFromLogs,
  formatDeadline,
  loadBoardData,
} from "./sic-rpc.mjs";

const els = {
  contractLink: document.getElementById("contract-link"),
  contractVersion: document.getElementById("contract-version"),
  feeBps: document.getElementById("fee-bps"),
  rpcInput: document.getElementById("rpc-input"),
  reloadBtn: document.getElementById("reload-btn"),
  logsBtn: document.getElementById("logs-btn"),
  rpcStatus: document.getElementById("rpc-status"),
  errorBanner: document.getElementById("error-banner"),
  errorText: document.getElementById("error-text"),
  retryBtn: document.getElementById("retry-btn"),
  infoBanner: document.getElementById("info-banner"),
  infoText: document.getElementById("info-text"),
  statTotal: document.getElementById("stat-total"),
  statOpen: document.getElementById("stat-open"),
  statActive: document.getElementById("stat-active"),
  statClosed: document.getElementById("stat-closed"),
  statEscrow: document.getElementById("stat-escrow"),
  statusFilters: document.getElementById("status-filters"),
  searchInput: document.getElementById("search-input"),
  tbody: document.getElementById("task-tbody"),
  contractEventsWrap: document.getElementById("contract-events-wrap"),
};

const params = new URLSearchParams(globalThis.location?.search || "");
const contractAddress = params.get("contract") || DEFAULT_CONTRACT;
const initialRpc = params.get("rpc") || "";
if (initialRpc) els.rpcInput.value = initialRpc;

let state = {
  board: null,
  selectedStatus: "All",
  search: "",
  logEnrichment: new Map(),
};

function shortHex(hex, left = 6, right = 4) {
  if (!hex) return "—";
  return `${hex.slice(0, 2 + left)}…${hex.slice(-right)}`;
}

function makeLink(href, label, className = "") {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  if (className) a.className = className;
  a.textContent = label;
  return a;
}

function badgeClass(status) {
  if (status === "Open") return "badge badge-open";
  if (status === "Assigned" || status === "Submitted") return "badge badge-active";
  if (status === "Disputed") return "badge badge-disputed";
  if (status === "Accepted" || status === "Resolved") return "badge badge-accepted";
  return "badge badge-closed";
}

function getRpcList() {
  const custom = els.rpcInput.value.trim();
  return custom ? [custom, ...DEFAULT_RPCS] : DEFAULT_RPCS;
}

function renderFilterPills(tasks) {
  const counts = new Map([["All", tasks.length]]);
  for (const s of STATUS_NAMES.slice(1)) counts.set(s, 0);
  for (const t of tasks) counts.set(t.status, (counts.get(t.status) || 0) + 1);

  els.statusFilters.replaceChildren();
  for (const label of ["All", "Open", "Assigned", "Submitted", "Disputed", "Accepted", "Resolved", "Refunded", "Cancelled"]) {
    const count = counts.get(label) || 0;
    if (label !== "All" && count === 0 && label !== "Open") continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill${state.selectedStatus === label ? " active" : ""}`;
    btn.textContent = `${label} (${count})`;
    btn.addEventListener("click", () => {
      state.selectedStatus = label;
      renderFilterPills(state.board?.tasks || []);
      renderRows();
    });
    els.statusFilters.appendChild(btn);
  }
}

function renderRows() {
  const tasks = state.board?.tasks || [];
  const q = state.search.trim().toLowerCase();
  const filtered = tasks.filter((t) => {
    if (state.selectedStatus !== "All" && t.status !== state.selectedStatus) return false;
    if (!q) return true;
    return (
      String(t.id).includes(q) ||
      t.poster.includes(q) ||
      (t.worker && t.worker.includes(q)) ||
      t.specHash.includes(q) ||
      t.status.toLowerCase().includes(q)
    );
  });

  // Sort Open tasks first, then descending task ID
  filtered.sort((a, b) => {
    if (a.status === "Open" && b.status !== "Open") return -1;
    if (b.status === "Open" && a.status !== "Open") return 1;
    return b.id - a.id;
  });

  els.tbody.replaceChildren();
  if (!filtered.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.className = "empty-cell";
    td.textContent = tasks.length ? "No tasks match the active filter." : "No tasks posted yet on this contract.";
    tr.appendChild(td);
    els.tbody.appendChild(tr);
    return;
  }

  for (const t of filtered) {
    const tr = document.createElement("tr");
    if (t.status === "Open") tr.className = "task-row-open";

    const extra = state.logEnrichment.get(t.id);

    // 1. ID
    const tdId = document.createElement("td");
    tdId.className = "mono";
    tdId.textContent = `#${t.id}`;
    tr.appendChild(tdId);

    // 2. Status
    const tdStatus = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = badgeClass(t.status);
    badge.textContent = t.status;
    tdStatus.appendChild(badge);
    tr.appendChild(tdStatus);

    // 3. Amount
    const tdAmt = document.createElement("td");
    const amtMain = document.createElement("div");
    amtMain.className = "mono";
    if (t.amountRaw > 0n) {
      amtMain.textContent = `${t.amountUsdc} USDC`;
      tdAmt.appendChild(amtMain);
    } else if (extra?.postedAmountUsdc) {
      amtMain.textContent = `${extra.postedAmountUsdc} USDC`;
      tdAmt.appendChild(amtMain);
      const sub = document.createElement("div");
      sub.className = "muted";
      sub.textContent = extra.workerNetUsdc
        ? `Paid ${extra.workerNetUsdc} (+${extra.feeUsdc} fee)`
        : "Escrow released";
      tdAmt.appendChild(sub);
    } else {
      amtMain.textContent = "0.00 USDC";
      tdAmt.appendChild(amtMain);
      if (t.status !== "Open" && t.status !== "Assigned" && t.status !== "Submitted") {
        const sub = document.createElement("div");
        sub.className = "muted";
        sub.textContent = "Released from escrow";
        tdAmt.appendChild(sub);
      }
    }
    tr.appendChild(tdAmt);

    // 4. Deadline
    const dl = formatDeadline(t.deadline);
    const tdDl = document.createElement("td");
    const dlRel = document.createElement("div");
    dlRel.textContent = dl.relative;
    const dlUtc = document.createElement("div");
    dlUtc.className = "muted mono";
    dlUtc.textContent = dl.utc;
    tdDl.append(dlRel, dlUtc);
    tr.appendChild(tdDl);

    // 5. Poster
    const tdPoster = document.createElement("td");
    tdPoster.appendChild(makeLink(`${BASESCAN_BASE_URL}/address/${t.poster}`, shortHex(t.poster), "mono"));
    tr.appendChild(tdPoster);

    // 6. Worker
    const tdWorker = document.createElement("td");
    if (t.worker) {
      tdWorker.appendChild(makeLink(`${BASESCAN_BASE_URL}/address/${t.worker}`, shortHex(t.worker), "mono"));
    } else {
      const span = document.createElement("span");
      span.className = "muted";
      span.textContent = "Unassigned";
      tdWorker.appendChild(span);
    }
    tr.appendChild(tdWorker);

    // 7. specHash + copy button
    const tdSpec = document.createElement("td");
    const specSpan = document.createElement("span");
    specSpan.className = "mono";
    specSpan.title = t.specHash;
    specSpan.textContent = shortHex(t.specHash, 8, 6);
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copy-btn";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard?.writeText(t.specHash);
        copyBtn.textContent = "Copied";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 1200);
      } catch {
        copyBtn.textContent = "Select";
      }
    });
    tdSpec.append(specSpan, copyBtn);
    tr.appendChild(tdSpec);

    // 8. Links
    const tdLinks = document.createElement("td");
    tdLinks.className = "mono";
    tdLinks.appendChild(makeLink(`${BASESCAN_BASE_URL}/address/${state.board.contractAddress}#events`, "Events"));
    if (extra?.settlementTxHash) {
      tdLinks.append(" · ", makeLink(`${BASESCAN_BASE_URL}/tx/${extra.settlementTxHash}`, "Payout Tx"));
    } else if (extra?.postTxHash) {
      tdLinks.append(" · ", makeLink(`${BASESCAN_BASE_URL}/tx/${extra.postTxHash}`, "Post Tx"));
    }
    tr.appendChild(tdLinks);

    els.tbody.appendChild(tr);
  }
}

function renderSummary(board) {
  els.contractLink.href = `${BASESCAN_BASE_URL}/address/${board.contractAddress}`;
  els.contractLink.textContent = shortHex(board.contractAddress, 6, 6);
  els.contractVersion.textContent = board.version;
  els.feeBps.textContent = `${(board.feeBps / 100).toFixed(2)}%`;

  const openCount = board.tasks.filter((t) => t.status === "Open").length;
  const activeCount = board.tasks.filter((t) =>
    t.status === "Assigned" || t.status === "Submitted" || t.status === "Disputed"
  ).length;
  const closedCount = board.tasks.length - openCount - activeCount;

  els.statTotal.textContent = String(board.totalTasks);
  els.statOpen.textContent = String(openCount);
  els.statActive.textContent = String(activeCount);
  els.statClosed.textContent = String(closedCount);
  els.statEscrow.textContent = `${board.totalEscrowedUsdc} USDC`;
  els.rpcStatus.textContent = `RPC: ${board.activeRpc} · ${board.rpcRequestsUsed} batched call(s)`;

  els.contractEventsWrap.replaceChildren(
    makeLink(`${BASESCAN_BASE_URL}/address/${board.contractAddress}#tokentxns`, "BaseScan USDC Transfers"),
    " · ",
    makeLink(`${BASESCAN_BASE_URL}/address/${board.contractAddress}#readContract`, "Read Contract")
  );
}

async function refreshBoard() {
  els.errorBanner.classList.add("hidden");
  els.reloadBtn.disabled = true;
  try {
    const board = await loadBoardData({ contractAddress, rpcUrls: getRpcList() });
    state.board = board;
    renderSummary(board);
    renderFilterPills(board.tasks);
    renderRows();
  } catch (err) {
    els.errorText.textContent = `Failed to load Base Mainnet contract state: ${err?.message || String(err)}`;
    els.errorBanner.classList.remove("hidden");
    els.rpcStatus.textContent = "RPC unavailable — check endpoint or retry.";
  } finally {
    els.reloadBtn.disabled = false;
  }
}

async function loadEventReceipts() {
  if (!state.board) return;
  els.logsBtn.disabled = true;
  els.infoBanner.classList.remove("hidden");
  els.infoText.textContent = "Querying Base Mainnet logs around task timestamps…";
  try {
    const pool = new RpcPool(getRpcList());
    const { enriched, warnings } = await enrichTasksFromLogs({
      contractAddress: state.board.contractAddress,
      tasks: state.board.tasks,
      rpcPool: pool,
    });
    for (const [tid, val] of enriched.entries()) {
      state.logEnrichment.set(tid, val);
    }
    renderRows();
    if (enriched.size > 0) {
      els.infoText.textContent = `Recovered on-chain amounts/receipts for ${enriched.size} task(s).`;
    } else if (warnings.length > 0) {
      els.infoText.textContent = `Public RPC limited eth_getLogs (${warnings[0]}). Supply an archive/logs-enabled Base RPC above or view BaseScan Events directly.`;
    } else {
      els.infoText.textContent = "No matching logs found inside bounded RPC block windows. View BaseScan Events link per row.";
    }
  } catch (err) {
    els.infoText.textContent = `Event lookup skipped: ${err?.message || String(err)}`;
  } finally {
    els.logsBtn.disabled = false;
  }
}

els.reloadBtn.addEventListener("click", refreshBoard);
els.retryBtn.addEventListener("click", refreshBoard);
els.logsBtn.addEventListener("click", loadEventReceipts);
els.searchInput.addEventListener("input", () => {
  state.search = els.searchInput.value;
  renderRows();
});

refreshBoard();
