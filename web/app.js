// UI. Vanilla ES modules — no bundler, no framework, because the whole point of
// this screen is that an operator can open it and pay people.

const state = {
  health: null,
  view: "roster",
  roster: null,
  plan: null,
  batchSize: 8,
  run: null,
  receipts: [],
  selectedReceipt: null,
};

const $ = (selector) => document.querySelector(selector);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await response.json().catch(() => ({ ok: false, error: "server returned no JSON" }));
  if (!response.ok) throw new Error(data.error ?? `request failed (${response.status})`);
  return data;
}

/* ---------------------------------------------------------------- navigation */

function showView(name) {
  state.view = name;
  for (const section of document.querySelectorAll(".view")) {
    section.classList.toggle("hidden", section.id !== `view-${name}`);
  }
  for (const step of document.querySelectorAll(".step")) {
    step.toggleAttribute("aria-current", step.dataset.view === name);
    if (step.dataset.view === name) step.setAttribute("aria-current", "step");
  }
  if (name === "receipts") loadReceipts();
}

document.querySelectorAll(".step").forEach((step) => {
  step.addEventListener("click", () => showView(step.dataset.view));
});

/* ------------------------------------------------------------------- roster */

function renderRoster(roster) {
  state.roster = roster;
  const body = $("#rosterTable tbody");
  body.replaceChildren();
  for (const row of roster.rows) {
    const tr = el("tr", row.status === "ok" ? "" : "error");
    tr.append(el("td", "", row.ref), el("td", "", row.name));
    const address = el("td");
    address.append(el("span", "addr", `${row.payAddress.slice(0, 14)}…${row.payAddress.slice(-6)}`));
    tr.append(address);
    const amount = el("td", "num", row.amountText);
    tr.append(amount);
    const statusCell = el("td");
    statusCell.append(el("span", `status ${row.status}`, row.status === "ok" ? "ok" : row.issues[0]));
    tr.append(statusCell);
    body.append(tr);
  }
  $("#rosterTotal").textContent = `${roster.rows.length} people · ${roster.totalDisplay}`;
  $("#runButton").disabled = !roster.ok;
}

$("#loadSample")?.addEventListener("click", async () => {
  const sample = await api("/api/sample");
  const result = await api("/api/roster", { method: "POST", body: { csv: sample.csv } });
  renderRoster({ ...result.roster, rowCount: result.roster.rows.length });
  refreshPlan();
});

$("#pasteToggle")?.addEventListener("click", () => {
  $("#pasteBox").classList.toggle("hidden");
});

$("#importCsv")?.addEventListener("click", async () => {
  const csv = $("#csvInput").value;
  try {
    const result = await api("/api/roster", { method: "POST", body: { csv } });
    renderRoster({ ...result.roster, rowCount: result.roster.rows.length });
    $("#csvStatus").textContent = result.roster.errors
      ? `${result.roster.errors} row(s) need attention`
      : "saved";
    refreshPlan();
  } catch (error) {
    $("#csvStatus").textContent = error.message;
  }
});

/* --------------------------------------------------------------------- plan */

async function refreshPlan() {
  const depositAmount = $("#depositAmount").value.trim();
  const withdrawAmount = $("#withdrawAmount").value.trim();
  const payload = {
    batchSize: Number($("#batchSize").value) || 1,
    deposit: depositAmount
      ? { amountText: depositAmount, minutesAgo: Number($("#depositMinutes").value) || 0 }
      : null,
    withdrawal: withdrawAmount ? { amountText: withdrawAmount } : null,
  };
  try {
    state.plan = await api("/api/plan", { method: "POST", body: payload });
    state.batchSize = payload.batchSize;
    renderShapes(state.plan.shapes);
    renderLeaks(state.plan.leaks);
    renderPlanSummary(state.plan);
  } catch (error) {
    $("#leaks").replaceChildren(el("p", "muted", error.message));
  }
}

function renderShapes(shapes) {
  const host = $("#shapeCards");
  host.replaceChildren();
  for (const shape of shapes ?? []) {
    const card = el("button", "shape");
    card.type = "button";
    card.setAttribute("aria-pressed", String(shape.maxGroup === state.batchSize));
    card.append(el("strong", "", shape.label));
    const nums = el("div", "nums");
    nums.append(el("span", "", `${shape.actions} tx`), el("span", "", `${shape.proofSeconds}s proof`));
    card.append(nums, el("p", "", shape.detail));
    card.addEventListener("click", () => {
      $("#batchSize").value = String(shape.maxGroup);
      refreshPlan();
    });
    host.append(card);
  }
}

function renderLeaks(leaks) {
  const host = $("#leaks");
  host.replaceChildren();
  if (!leaks || leaks.length === 0) {
    host.append(el("p", "muted", "No leaks to report for this shape."));
    return;
  }
  for (const leak of leaks) {
    const card = el("div", `leak ${leak.severity}`);
    const head = el("header");
    head.append(el("span", `badge ${leak.severity}`, leak.severity), el("strong", "", leak.title));
    card.append(head, el("p", "", leak.detail));
    if (leak.fix) card.append(el("p", "fix", `→ ${leak.fix}`));
    host.append(card);
  }
}

function renderPlanSummary(plan) {
  const host = $("#planSummary");
  host.replaceChildren();
  const batches = plan.plan ?? [];
  const rows = state.roster?.rows?.filter((row) => row.status === "ok") ?? [];
  const total = rows.reduce((sum, row) => sum + Number(row.amountUnits), 0);
  const item = (label, value) => {
    const li = el("li");
    li.append(el("span", "", label), el("span", "", value));
    host.append(li);
  };
  item("People", String(rows.length));
  item("Transactions", String(batches.length));
  item("Proof time", `${batches.reduce((sum, batch) => sum + batch.proofSeconds, 0)}s`);
  item("Payout", state.roster?.totalDisplay ?? "—");
  if (plan.leaks?.some((leak) => leak.severity === "high")) {
    item("Warnings", "1+ high-severity leak");
  }
  if (total === 0) item("Note", "roster is empty");
}

["#batchSize", "#depositAmount", "#depositMinutes", "#withdrawAmount"].forEach((selector) => {
  $(selector)?.addEventListener("change", refreshPlan);
});

$("#runButton")?.addEventListener("click", async () => {
  const button = $("#runButton");
  button.disabled = true;
  button.textContent = "Building…";
  try {
    const depositAmount = $("#depositAmount").value.trim();
    const withdrawAmount = $("#withdrawAmount").value.trim();
    const result = await api("/api/runs", {
      method: "POST",
      body: {
        batchSize: Number($("#batchSize").value) || 1,
        period: $("#period").value.trim() || undefined,
        deposit: depositAmount
          ? { amountText: depositAmount, minutesAgo: Number($("#depositMinutes").value) || 0 }
          : null,
        withdrawal: withdrawAmount ? { amountText: withdrawAmount } : null,
      },
    });
    state.run = result.run;
    renderRun(result.run);
    showView("run");
    await loadState();
  } catch (error) {
    alert(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Build payroll transaction";
  }
});

/* ---------------------------------------------------------------------- run */

function renderRun(run) {
  $("#runTitle").textContent = `${run.id} · ${run.totals.display} to ${run.totals.people} people`;
  $("#runSubtitle").textContent = run.mode === "sdk"
    ? "Built with the AnomaPay SDK. Each batch is one signed action; the payload below is what the backend proves."
    : "Built in simulated mode — the payload shape is right, the resource math is a stand-in.";

  const body = $("#runBody");
  body.replaceChildren();

  const meta = el("div", "run-meta");
  for (const [label, value] of [
    ["Chain", run.chain],
    ["Mode", run.mode === "sdk" ? "AnomaPay SDK" : "simulated"],
    ["Batches", String(run.batches.length)],
    ["Run commitment", `${run.runCommitment.slice(0, 16)}…`],
    ["Receipts", String(run.receiptIds.length)],
  ]) {
    const span = el("span");
    span.append(document.createTextNode(`${label} `), el("b", "", value));
    meta.append(span);
  }
  body.append(meta);

  for (const batch of run.batches) {
    const card = el("div", "batch");
    card.append(el("h4", "", `Batch ${batch.index + 1} · ${batch.size} people · ${batch.totalDisplay}`));
    card.append(el("div", "digest", batch.digest));
    const row = el("div", "row");
    row.append(
      el("span", "", `${batch.stats.resources} resources (${batch.stats.created} created, ${batch.stats.consumed} consumed)`),
      el("span", "", `change back: ${batch.stats.changeResources}`),
      el("span", "", `~${batch.stats.proofSeconds}s to prove`),
      el("span", "", `${batch.refs.length} payees`),
    );
    card.append(row);
    const details = el("details");
    details.append(el("summary", "", "Payload"));
    const pre = el("pre", "", JSON.stringify(batch.parameters, (key, value) =>
      typeof value === "bigint" ? value.toString() : value, 2));
    details.append(pre);
    card.append(details);
    body.append(card);
  }
}

/* ----------------------------------------------------------------- receipts */

async function loadReceipts() {
  const data = await api("/api/receipts");
  state.receipts = data.receipts;
  const host = $("#receiptList");
  host.replaceChildren();
  if (data.receipts.length === 0) {
    host.append(el("p", "muted", "No receipts yet — build a run first."));
    return;
  }
  for (const receipt of data.receipts) {
    const button = el("button", "receipt");
    button.type = "button";
    const who = el("div", "who");
    who.append(el("strong", "", receipt.name), el("span", "", `${receipt.ref} · ${receipt.id}`));
    button.append(who, el("span", "amt", receipt.amountDisplay));
    button.addEventListener("click", () => selectReceipt(receipt.id, button));
    host.append(button);
  }
}

async function selectReceipt(id, button) {
  for (const node of document.querySelectorAll(".receipt")) node.removeAttribute("aria-pressed");
  button?.setAttribute("aria-pressed", "true");
  const data = await api(`/api/receipts/${id}`);
  state.selectedReceipt = data.receipt;
  renderReceiptPanel(data.receipt);
}

const CLAIM_LABELS = {
  payer: "Paid by",
  payee: "Paid to",
  amount: "Amount",
  period: "Period",
  paid_at: "Paid on",
  run: "Payroll run",
};

function renderReceiptPanel(receipt) {
  const panel = $("#receiptPanel");
  panel.replaceChildren();
  panel.append(el("h3", "", receipt.name));
  panel.append(el("p", "muted small", `${receipt.amountDisplay} · ${receipt.id}`));
  panel.append(el("h3", "", "What this receipt can prove"));
  const list = el("div", "claim-list");
  // Default: exactly what an accountant needs. Nothing else leaves the device.
  const defaults = new Set(["amount", "period", "payer", "paid_at"]);
  for (const claim of receipt.bundle.claims) {
    const row = el("label", "claim");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = claim.k;
    box.checked = defaults.has(claim.k);
    row.append(box, el("span", "", CLAIM_LABELS[claim.k] ?? claim.k), el("span", "val", String(claim.value).slice(0, 22)));
    list.append(row);
  }
  panel.append(list);

  const button = el("button", "primary wide", "Create disclosure link");
  const output = el("div", "linkbox");
  button.addEventListener("click", async () => {
    const claims = [...list.querySelectorAll("input:checked")].map((input) => input.value);
    if (claims.length === 0) {
      output.textContent = "Choose at least one claim.";
      return;
    }
    try {
      const result = await api(`/api/receipts/${receipt.id}/disclose`, { method: "POST", body: { claims } });
      const absolute = `${location.origin}${result.url}`;
      output.replaceChildren();
      const link = el("a", "", absolute);
      link.href = result.url;
      link.target = "_blank";
      link.rel = "noopener";
      output.append(el("strong", "", "Discloses: "), document.createTextNode(result.disclosed.join(", ")), el("br"), link);
    } catch (error) {
      output.textContent = error.message;
    }
  });
  panel.append(button, output);
}

/* ---------------------------------------------------------------------- boot */

async function loadState() {
  const data = await api("/api/state");
  state.health = data;
  $("#modePill").textContent = data.mode === "sdk" ? "AnomaPay SDK" : "simulated";
  $("#modePill").className = `pill ${data.mode === "sdk" ? "live" : "sim"}`;
  $("#chainPill").textContent = `${data.chain.name} · ${data.token.symbol}`;
  $("#footMode").textContent = data.mode === "sdk"
    ? "Payloads built with @anomaorg/anoma-app-sdk"
    : "Simulated mode: SDK not loaded";
  if (data.employer) {
    $("#balancePill").textContent = `Shielded balance ${formatUnits(data.employer.shieldedUnits, data.token.decimals)} ${data.token.symbol}`;
  }
  renderRoster(data.roster);
  return data;
}

function formatUnits(units, decimals) {
  const value = BigInt(units ?? "0");
  const divisor = 10n ** BigInt(decimals);
  const whole = value / divisor;
  const frac = value % divisor;
  const text = frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(decimals, "0").replace(/0+$/, "")}`;
  return text.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

async function boot() {
  const now = new Date();
  $("#period").value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  await loadState();
  await refreshPlan();
}

boot().catch((error) => {
  document.body.insertAdjacentHTML("afterbegin", `<div class="card" style="margin:20px;border-color:#7a2230">${error.message}</div>`);
});
