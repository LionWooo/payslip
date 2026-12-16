// The page a payee can send to an accountant, a landlord, or a visa officer.
// It is deliberately boring: no app, no wallet, no login. Just the claims the
// payee chose, and whether each signature checks out.

const LABELS = {
  payer: "Paid by",
  payee: "Paid to",
  amount: "Amount",
  period: "Period",
  paid_at: "Paid on",
  run: "Payroll run",
};

export function renderVerifyPage({ result, error }) {
  if (error) {
    return page(`
      <section class="card bad">
        <h1>This link proves nothing</h1>
        <p>${escapeHtml(error)}</p>
      </section>`);
  }

  const claims = result.claims
    .map(
      (claim) => `
        <div class="claim">
          <dt>${escapeHtml(LABELS[claim.k] ?? claim.k)}</dt>
          <dd>${escapeHtml(formatValue(claim.k, claim.value))}</dd>
        </div>`,
    )
    .join("");

  const headline = result.ok
    ? `<h1>Signed by the payer, on ${result.claims.length} claim${result.claims.length === 1 ? "" : "s"}</h1>`
    : `<h1>Signature check failed</h1>`;

  const note = result.ok
    ? `<p class="muted">Each claim above carries its own Ed25519 signature from the payer's receipt key.
        Everything not listed — the payer's other payments, the rest of the roster, the payee's pay address —
        was withheld by the person who sent you this link.</p>`
    : `<p>${result.rejected.map((entry) => escapeHtml(`${entry.k}: ${entry.reason}`)).join("<br>")}</p>`;

  return page(`
    <section class="card ${result.ok ? "good" : "bad"}">
      ${headline}
      <p class="muted">Receipt <code>${escapeHtml(result.receiptId ?? "")}</code> · payer key
        <code>${escapeHtml(result.employer ?? "")}</code></p>
      <dl>${claims}</dl>
      ${note}
    </section>`);
}

function formatValue(key, value) {
  if (key === "run") return String(value).slice(0, 16) + "…";
  return String(value);
}

function page(body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Payslip — receipt check</title>
<style>
  :root { color-scheme: dark; }
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 0;
         background: #0b0f14; color: #e8eef5;
         font: 16px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  .card { width: min(560px, calc(100% - 32px)); background: #111821; border: 1px solid #1f2a37;
          border-radius: 16px; padding: 28px 28px 22px; box-shadow: 0 20px 60px rgba(0,0,0,.45); }
  .card.good { border-color: #1f6f4a; }
  .card.bad { border-color: #7a2230; }
  h1 { font-size: 20px; margin: 0 0 6px; letter-spacing: -0.01em; }
  .muted { color: #8ba0b6; font-size: 13px; }
  code { background: #0b1118; border: 1px solid #1f2a37; border-radius: 6px; padding: 1px 5px; font-size: 12px; }
  dl { margin: 18px 0 6px; display: grid; gap: 10px; }
  .claim { display: grid; grid-template-columns: 108px 1fr; gap: 12px; align-items: baseline;
           border-bottom: 1px dashed #1f2a37; padding-bottom: 8px; }
  dt { color: #8ba0b6; font-size: 13px; }
  dd { margin: 0; font-size: 15px; font-weight: 600; }
</style>
</head>
<body>${body}</body>
</html>`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
