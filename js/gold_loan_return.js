let returnPageLoans = [];
let returnPageRecords = [];
let selectedReturnLoan = null;

const returnEscape = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("gold-return-search").addEventListener("input", renderReturnLoans);
  document.getElementById("gold-return-body").addEventListener("click", event => {
    const button = event.target.closest("[data-return-loan]");
    if (button) openReturnModal(returnPageLoans.find(loan => String(loan.ID) === button.dataset.returnLoan));
  });
  document.getElementById("gold-return-form").addEventListener("submit", saveGoldReturn);
  ["gold-return-close", "gold-return-cancel"].forEach(id => document.getElementById(id).addEventListener("click", closeReturnModal));
  loadReturnLoans();
});

async function loadReturnLoans() {
  const body = document.getElementById("gold-return-body");
  try {
    const data = await fetchAppData("gold_emi_report", true);
    returnPageLoans = data.gold_loans || [];
    returnPageRecords = data.gold_returns || [];
    renderReturnLoans();
  } catch (error) {
    console.error(error);
    body.innerHTML = '<tr><td colspan="7" class="gold-table-loading"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>Gold Loan records could not be loaded.</td></tr>';
  }
}

function returnArticles(loan) {
  try {
    const articles = JSON.parse(loan["Gold Articles Details"] || "[]");
    return Array.isArray(articles) ? articles : [];
  } catch (_) { return []; }
}

function returnedArticleIndexes(loan) {
  return new Set(returnPageRecords.filter(item => String(item["Loan ID"] || "") === String(loan.ID)).map(item => Number(item["Article Index"])));
}

function renderReturnLoans() {
  const body = document.getElementById("gold-return-body");
  const query = document.getElementById("gold-return-search").value.trim().toLocaleLowerCase();
  const canEdit = !window.hasAppPermission || window.hasAppPermission("gold", "edit");
  const matches = returnPageLoans.filter(loan => [loan.ID, loan["Application No"], loan["Borrower Name"], loan["Mobile No"]].some(value => String(value || "").toLocaleLowerCase().includes(query)));
  if (!matches.length) {
    body.innerHTML = `<tr><td colspan="7" style="padding:28px;text-align:center">${query ? "No Gold Loan customer matches your search." : "No Gold Loan customers found."}</td></tr>`;
    return;
  }
  body.innerHTML = matches.map(loan => {
    const articles = returnArticles(loan);
    const returned = returnedArticleIndexes(loan);
    const remaining = articles.filter((_, index) => !returned.has(index));
    const weight = remaining.reduce((sum, item) => sum + Number(item.netWeight || 0), 0);
    const countLabel = remaining.length ? `<span class="return-item-count">${remaining.length} item${remaining.length === 1 ? "" : "s"} remaining</span>` : '<span class="return-item-count is-empty">All items returned</span>';
    const action = remaining.length && canEdit ? `<button type="button" class="return-action" data-return-loan="${returnEscape(loan.ID)}"><i class="fa-solid fa-arrow-rotate-left"></i> Return item</button>` : "—";
    return `<tr><td><span class="return-loan-id">${returnEscape(loan.ID || "—")}</span></td><td>${returnEscape(loan["Application No"] || "—")}</td><td><strong>${returnEscape(loan["Borrower Name"] || "—")}</strong></td><td>${returnEscape(loan["Mobile No"] || "—")}</td><td><span class="return-gold-weight">${weight.toFixed(3)} g <small>(${(weight / 11.664).toFixed(3)} bhori)</small></span></td><td>${countLabel}</td><td>${action}</td></tr>`;
  }).join("");
}

function openReturnModal(loan) {
  if (!loan) return;
  selectedReturnLoan = loan;
  const returns = returnPageRecords.filter(item => String(item["Loan ID"] || "") === String(loan.ID));
  const returned = returnedArticleIndexes(loan);
  const articles = returnArticles(loan);
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const dateInput = document.getElementById("gold-return-date");
  dateInput.min = todayIso;
  dateInput.value = todayIso;
  document.getElementById("gold-return-time").value = `${String(today.getHours()).padStart(2, "0")}:${String(today.getMinutes()).padStart(2, "0")}`;
  document.getElementById("gold-return-note").value = "";
  document.getElementById("gold-return-customer").textContent = `${loan["Borrower Name"] || "Customer"} · Loan ID ${loan.ID}`;
  const options = articles.map((article, index) => {
    const isReturned = returned.has(index);
    const details = `${article.description || `Item ${index + 1}`} · ${article.purity || ""} · ${Number(article.netWeight || 0).toFixed(3)} g (${(Number(article.netWeight || 0) / 11.664).toFixed(3)} bhori)`;
    return `<label class="gold-return-option"><input type="checkbox" name="gold-return-article" value="${index}" ${isReturned ? "disabled" : ""}><span>${returnEscape(details)}${isReturned ? " (Already returned)" : ""}</span></label>`;
  }).join("");
  document.getElementById("gold-return-articles").innerHTML = options || "No pledged gold items are recorded on this loan.";
  const history = returns.map(item => `${item["Return Date"] || ""} ${item["Return Time"] || ""} · ${item["Article Description"] || `Item ${Number(item["Article Index"]) + 1}`} · ${Number(item["Net Weight (g)"] || 0).toFixed(3)} g · Receipt ${item["Receipt ID"] || ""}`).join("\n");
  document.getElementById("gold-return-history").textContent = history ? `Previous returns:\n${history}` : "No gold has been returned yet.";
  document.getElementById("gold-return-modal").classList.remove("hidden");
}

function closeReturnModal() {
  document.getElementById("gold-return-modal").classList.add("hidden");
  selectedReturnLoan = null;
}

async function saveGoldReturn(event) {
  event.preventDefault();
  const loan = selectedReturnLoan;
  if (!loan) return;
  const articleIndexes = Array.from(document.querySelectorAll("input[name='gold-return-article']:checked"), input => Number(input.value));
  if (!articleIndexes.length) return alert("Select at least one pledged gold item to return.");
  const returnDate = document.getElementById("gold-return-date").value;
  if (!returnDate) return alert("Select the return date.");
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  if (returnDate < todayIso) return alert("Past dates cannot be selected for a gold return.");
  const returnTime = document.getElementById("gold-return-time").value;
  if (!returnTime) return alert("Select the return time.");
  const popup = window.open("", "_blank", "width=700,height=750");
  if (!popup) return alert("Please allow pop-ups to print the gold return receipt.");
  const button = document.getElementById("gold-return-submit");
  button.disabled = true;
  button.textContent = "Saving return…";
  try {
    const response = await postAppData({ action: "record_gold_return", loanId: loan.ID, articleIndexes, returnDate, returnTime, note: document.getElementById("gold-return-note").value.trim() });
    const result = await response.json();
    if (result.status !== "success") throw new Error(result.message || "Gold return could not be saved.");
    closeReturnModal();
    printReturnReceipt(popup, result);
    await loadReturnLoans();
  } catch (error) {
    popup.close();
    alert(error.message || "Gold return could not be saved.");
  } finally {
    button.disabled = false;
    button.textContent = "Save Return & Print Receipt";
  }
}

function printReturnReceipt(popup, receipt) {
  const rows = (receipt.items || []).map(item => `<tr><td>${returnEscape(item.description)}</td><td>${returnEscape(item.purity || "—")}</td><td>${Number(item.netWeight || 0).toFixed(3)} g (${(Number(item.netWeight || 0) / 11.664).toFixed(3)} bhori)</td></tr>`).join("");
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Gold Return Receipt</title><style>body{font:15px Arial,sans-serif;color:#172033;padding:30px;max-width:650px;margin:auto}.head{border-bottom:3px solid #b8860b;padding-bottom:14px;display:flex;justify-content:space-between}h1{margin:0;color:#805b08;font-size:24px}.muted{color:#64748b;font-size:13px}table{border-collapse:collapse;width:100%;margin:22px 0}th,td{text-align:left;padding:10px;border-bottom:1px solid #dbe3ed}.note{margin-top:16px}@media print{body{padding:0}}</style></head><body><div class="head"><div><h1>Gold Return Receipt</h1><div class="muted">Loan Management</div></div><div class="muted">Receipt: ${returnEscape(receipt.receiptId)}<br>Returned: ${returnEscape(receipt.returnDate)} ${returnEscape(receipt.returnTime || "")}</div></div><p>Customer: <strong>${returnEscape(receipt.customerName)}</strong><br>Application: ${returnEscape(receipt.applicationNo)} · ID: ${returnEscape(receipt.loanId)}</p><table><thead><tr><th>Item</th><th>Purity</th><th>Weight</th></tr></thead><tbody>${rows}</tbody></table><p><strong>Returned items:</strong> ${Number(receipt.items?.length || 0)}</p><p class="note">Note: ${returnEscape(receipt.note || "—")}</p><p class="muted">This is a computer-generated gold return receipt.</p><script>window.onload=()=>window.print();</script></body></html>`);
  popup.document.close();
}
