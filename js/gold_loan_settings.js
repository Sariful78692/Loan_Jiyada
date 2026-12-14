let goldInterestRateRecords_ = [];

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("gold-interest-rate-form");
  form.addEventListener("submit", saveGoldInterestRate_);
  document.getElementById("gold-over30-fine-form").addEventListener("submit", saveGoldOver30FineRate_);
  document.getElementById("gold-interest-unit").addEventListener("change", fillGoldInterestRateForm_);
  document.getElementById("gold-interest-rate-list").addEventListener("click", handleGoldInterestRateAction_);
  loadGoldInterestRates_();
});

async function loadGoldInterestRates_() {
  const list = document.getElementById("gold-interest-rate-list");
  try {
    const settings = await fetchAppData("app_settings", true);
    renderGoldInterestRates_(Array.isArray(settings.goldInterestRates) ? settings.goldInterestRates : []);
    document.getElementById("gold-over30-fine-rate").value = Number(settings.over30DayFineRate || 0);
    showGoldFineEffectiveDate_(settings.over30DayFineEffectiveFrom);
  } catch (error) {
    list.innerHTML = '<tr><td colspan="3" class="gold-rate-empty">Could not load saved rates. Check your connection and try again.</td></tr>';
    showGoldRateMessage_(error.message || "Could not load saved interest rates.", true);
  }
}

async function saveGoldOver30FineRate_(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const rate = Number(document.getElementById("gold-over30-fine-rate").value);
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i><span>Saving...</span>';
  showGoldRateMessage_("", false, "gold-fine-rate-message");
  try {
    const response = await postAppData({ action: "save_gold_over30_day_fine_rate", rate });
    const result = await response.json();
    if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not save the fine interest rate.");
    showGoldFineEffectiveDate_(result.over30DayFineEffectiveFrom);
    showGoldRateMessage_(`Fine interest saved. It applies to new Gold Loans from ${result.over30DayFineEffectiveFrom}.`, false, "gold-fine-rate-message");
  } catch (error) {
    showGoldRateMessage_(error.message || "Could not save the fine interest rate.", true, "gold-fine-rate-message");
  } finally {
    button.disabled = false;
    button.innerHTML = '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i><span>Save Fine Interest</span>';
  }
}

function showGoldFineEffectiveDate_(effectiveFrom) {
  const element = document.getElementById("gold-fine-rate-effective-date");
  element.textContent = effectiveFrom
    ? `This fine rate applies to Gold Loan applications dated ${effectiveFrom} or later.`
    : "Save this rate to apply it to Gold Loan applications from today onward.";
}

function renderGoldInterestRates_(rates) {
  const list = document.getElementById("gold-interest-rate-list");
  goldInterestRateRecords_ = Array.isArray(rates) ? rates : [];
  const sorted = [...goldInterestRateRecords_].sort((a, b) => a.unit === b.unit ? 0 : a.unit === "Months" ? -1 : 1);
  if (!sorted.length) {
    list.innerHTML = '<tr><td colspan="3" class="gold-rate-empty">No rates added yet.</td></tr>';
    fillGoldInterestRateForm_();
    return;
  }
  list.replaceChildren(...sorted.map(item => {
    const row = document.createElement("tr");
    const unit = document.createElement("td");
    unit.textContent = item.unit === "Days" ? "Day" : "Month";
    const rate = document.createElement("td");
    rate.textContent = `${Number(item.rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}%`;
    const actions = document.createElement("td");
    actions.className = "gold-rate-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "gold-rate-action gold-rate-edit";
    edit.dataset.action = "edit";
    edit.dataset.unit = item.unit;
    edit.dataset.rate = item.rate;
    edit.innerHTML = '<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span>Edit</span>';
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "gold-rate-action gold-rate-delete";
    remove.dataset.action = "delete";
    remove.dataset.unit = item.unit;
    remove.innerHTML = '<i class="fa-solid fa-trash" aria-hidden="true"></i><span>Delete</span>';
    actions.append(edit, remove);
    row.append(unit, rate, actions);
    return row;
  }));
  fillGoldInterestRateForm_();
}

async function saveGoldInterestRate_(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const unit = document.getElementById("gold-interest-unit").value;
  const rate = Number(document.getElementById("gold-interest-value").value);
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i><span>Saving...</span>';
  showGoldRateMessage_("", false);
  try {
    const response = await postAppData({ action: "save_gold_interest_rate", unit, rate });
    const result = await response.json();
    if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not save the interest rate.");
    sessionStorage.removeItem(`${APP_DATA_CACHE_KEY}_app_settings`);
    const settings = await fetchAppData("app_settings", true);
    renderGoldInterestRates_(settings.goldInterestRates || result.goldInterestRates || []);
    form.reset();
    fillGoldInterestRateForm_();
    showGoldRateMessage_(`${unit === "Days" ? "Day" : "Month"} interest rate saved.`, false);
  } catch (error) {
    showGoldRateMessage_(error.message || "Could not save the interest rate.", true);
  } finally {
    button.disabled = false;
    button.innerHTML = '<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i><span>Save Interest Rate</span>';
  }
}

function fillGoldInterestRateForm_() {
  const unit = document.getElementById("gold-interest-unit").value;
  const value = document.getElementById("gold-interest-value");
  const match = goldInterestRateRecords_.find(item => item.unit === unit);
  value.value = match ? match.rate : "";
}

async function handleGoldInterestRateAction_(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const unit = button.dataset.unit;
  if (button.dataset.action === "edit") {
    document.getElementById("gold-interest-unit").value = unit;
    document.getElementById("gold-interest-value").value = button.dataset.rate;
    document.getElementById("gold-interest-value").focus();
    showGoldRateMessage_(`${unit === "Days" ? "Day" : "Month"} rate loaded. Change it and save to update.`, false);
    return;
  }
  if (!window.confirm(`Delete the saved ${unit === "Days" ? "Day" : "Month"} interest rate?`)) return;
  button.disabled = true;
  try {
    const response = await postAppData({ action: "delete_gold_interest_rate", unit });
    const result = await response.json();
    if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not delete the interest rate.");
    sessionStorage.removeItem(`${APP_DATA_CACHE_KEY}_app_settings`);
    const settings = await fetchAppData("app_settings", true);
    renderGoldInterestRates_(settings.goldInterestRates || result.goldInterestRates || []);
    showGoldRateMessage_(`${unit === "Days" ? "Day" : "Month"} interest rate deleted.`, false);
  } catch (error) {
    showGoldRateMessage_(error.message || "Could not delete the interest rate.", true);
  } finally {
    button.disabled = false;
  }
}

function showGoldRateMessage_(message, isError, elementId = "gold-rate-message") {
  const element = document.getElementById(elementId);
  element.hidden = !message;
  element.textContent = message;
  element.classList.toggle("is-error", Boolean(isError));
}
