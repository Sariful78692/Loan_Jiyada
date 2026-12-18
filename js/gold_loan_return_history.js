let goldReturnHistoryRecords = [];
let goldReturnHistoryLoans = [];

const historyEscape = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("gold-return-history-search").addEventListener("input", renderGoldReturnHistory);
  document.getElementById("gold-return-history-body").addEventListener("click", event => {
    const button = event.target.closest("[data-print-receipt]");
    if (button) printSavedGoldReturnReceipt(button.dataset.printReceipt);
  });
  loadGoldReturnHistory();
});

async function loadGoldReturnHistory() {
  const body = document.getElementById("gold-return-history-body");
  try {
    const data = await fetchAppData("gold_emi_report", true);
    goldReturnHistoryRecords = data.gold_returns || [];
    goldReturnHistoryLoans = data.gold_loans || [];
    renderGoldReturnHistory();
  } catch (error) {
    console.error(error);
    body.innerHTML = '<tr><td colspan="11" class="gold-history-loading"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>Gold Return History could not be loaded.</td></tr>';
  }
}

function renderGoldReturnHistory() {
  const body = document.getElementById("gold-return-history-body");
  const query = document.getElementById("gold-return-history-search").value.trim().toLocaleLowerCase();
  const records = goldReturnHistoryRecords.slice().sort((a, b) => String(b.Timestamp || b["Return Date"] || "").localeCompare(String(a.Timestamp || a["Return Date"] || "")));
  const matches = records.filter(item => {
    const loan = goldReturnHistoryLoans.find(entry => String(entry.ID) === String(item["Loan ID"] || ""));
    return [item["Customer Name"], loan?.["Mobile No"], item["Loan ID"], item["Application No"], item["Article Description"], item.Purity, item["Receipt ID"], item.Note]
      .some(value => String(value || "").toLocaleLowerCase().includes(query));
  });
  if (!matches.length) {
    body.innerHTML = `<tr><td colspan="11" style="padding:26px;text-align:center">${query ? "No gold return record matches your search." : "No gold items have been returned yet."}</td></tr>`;
    return;
  }
  const printedReceipts = new Set();
  body.innerHTML = matches.map(item => {
    const loan = goldReturnHistoryLoans.find(entry => String(entry.ID) === String(item["Loan ID"] || ""));
    const weight = Number(item["Net Weight (g)"] || 0);
    const timestamp = String(item.Timestamp || "");
    const fallbackTime = timestamp.includes(" ") ? timestamp.split(" ").slice(1).join(" ") : "";
    const when = `${item["Return Date"] || timestamp.split(" ")[0] || "—"} ${item["Return Time"] || fallbackTime}`.trim();
    const receiptId = String(item["Receipt ID"] || "");
    const printAction = receiptId && !printedReceipts.has(receiptId) ? `<button type="button" class="history-print-button" data-print-receipt="${historyEscape(receiptId)}"><i class="fa-solid fa-print" aria-hidden="true"></i> Print Receipt</button>` : "—";
    if (receiptId) printedReceipts.add(receiptId);
    return `<tr><td>${historyEscape(when)}</td><td>${historyEscape(item["Customer Name"] || loan?.["Borrower Name"] || "—")}</td><td>${historyEscape(loan?.["Mobile No"] || "—")}</td><td>${historyEscape(item["Loan ID"] || "—")}</td><td>${historyEscape(item["Application No"] || "—")}</td><td>${historyEscape(item["Article Description"] || "—")}</td><td>${historyEscape(item.Purity || "—")}</td><td>${weight.toFixed(3)} g (${(weight / 11.664).toFixed(3)} bhori)</td><td>${historyEscape(receiptId || "—")}</td><td>${historyEscape(item.Note || "—")}</td><td>${printAction}</td></tr>`;
  }).join("");
}

function printSavedGoldReturnReceipt(receiptId) {
  const records = goldReturnHistoryRecords.filter(item => String(item["Receipt ID"] || "") === String(receiptId));
  if (!records.length) return;
  const first = records[0];
  const loan = goldReturnHistoryLoans.find(item => String(item.ID) === String(first["Loan ID"] || ""));
  const rows = records.map(item => {
    const weight = Number(item["Net Weight (g)"] || 0);
    return `<tr><td>${historyEscape(item["Article Description"] || "—")}</td><td>${historyEscape(item.Purity || "—")}</td><td>${weight.toFixed(3)} g (${(weight / 11.664).toFixed(3)} bhori)</td></tr>`;
  }).join("");
  const popup = window.open("", "_blank", "width=700,height=750");
  if (!popup) return alert("Please allow pop-ups to print the gold return receipt.");
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Gold Return Receipt ${historyEscape(receiptId)}</title><style>body{font:15px Arial,sans-serif;color:#172033;padding:30px;max-width:650px;margin:auto}.head{border-bottom:3px solid #b8860b;padding-bottom:14px;display:flex;justify-content:space-between;gap:20px}h1{margin:0;color:#805b08;font-size:24px}.muted{color:#64748b;font-size:13px}table{border-collapse:collapse;width:100%;margin:22px 0}th,td{text-align:left;padding:10px;border-bottom:1px solid #dbe3ed}.note{margin-top:16px}@media print{body{padding:0}}</style></head><body><div class="head"><div><h1>Gold Return Receipt</h1><div class="muted">Loan Management</div></div><div class="muted">Receipt: ${historyEscape(receiptId)}<br>Returned: ${historyEscape(first["Return Date"] || "—")} ${historyEscape(first["Return Time"] || "")}</div></div><p>Customer: <strong>${historyEscape(first["Customer Name"] || loan?.["Borrower Name"] || "—")}</strong><br>Application: ${historyEscape(first["Application No"] || "—")} · ID: ${historyEscape(first["Loan ID"] || "—")}</p><table><thead><tr><th>Item</th><th>Purity</th><th>Weight</th></tr></thead><tbody>${rows}</tbody></table><p><strong>Returned items:</strong> ${records.length}</p><p class="note">Note: ${historyEscape(first.Note || "—")}</p><p class="muted">This is a computer-generated gold return receipt.</p><script>window.onload=()=>window.print();</script></body></html>`);
  popup.document.close();
}
