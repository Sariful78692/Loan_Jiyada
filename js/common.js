// ---------------- Common Setup (সব পেজে চলবে) ---------------- //

// আপনার Google Apps Script এর আসল /exec URL — echo/temporary URL কখনো এখানে বসাবেন না
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzbbBck1AJRNcAKkn-R0JMp24zy6ZiCNclwy3LdyZWaD6GCWA8t6JjjLxilROdkgH-GBQ/exec";
const APPS_SCRIPT_READ_URLS = [
  APPS_SCRIPT_URL
];

function appAuthQuery_() {
  return `authToken=${encodeURIComponent(localStorage.getItem("loanSessionToken") || "")}`;
}

function hasAppPermission(module, action) {
  if (localStorage.getItem("loanRole") === "admin") return true;
  try {
    const permissions = JSON.parse(localStorage.getItem("loanPermissions") || "{}");
    const assigned = Array.isArray(permissions[module]) ? permissions[module] : [];
    return action === "view"
      ? assigned.includes("view") || assigned.some(value => value !== "create" && value !== "view")
      : assigned.includes(action);
  } catch (_) { return false; }
}
window.hasAppPermission = hasAppPermission;

function appLoanModule_(value) {
  const type = String(value || "").toLowerCase();
  return type.includes("gold") ? "gold" : type.includes("group") ? "group" : type.includes("personal") ? "personal" : type.includes("indusind") ? "indusind" : "rd";
}

const APP_DATA_CACHE_KEY = "loanAppDataCache_v1";
const APP_DATA_CACHE_MAX_AGE_MS = 60000;
const appDataRequests = new Map();
const OFFLINE_QUEUE_DB_NAME = "loanManagerOfflineQueue";
const OFFLINE_QUEUE_DB_VERSION = 2;
let offlineQueueDbPromise = null;
let offlineQueueSyncPromise = null;
let currentOfflineFormDraftId = "";
let appWriteInProgressCount = 0;

async function fetchAppData(view = "", forceRefresh = false, loanType = "") {
  const readPermissions = {
    rd_customer_details: ["rd", "view"], group_details: ["group", "view"], collection_report: ["reports", "view"],
    customer_report: ["reports", "view"], gold_emi_report: ["gold", "view"], gold_application_no: ["gold", "create"],
    indusind_accounts: ["indusind", "view"], personal_loan_entries: ["personal", "view"], personal_loan_payments: ["personal", "view"]
  };
  const requested = view === "loan_customers" ? [appLoanModule_(loanType), "view"] : (readPermissions[view] || (view === "app_settings" ? null : ["dashboard", "view"]));
  if (requested && !hasAppPermission(requested[0], requested[1])) throw new Error("Your account does not have permission to view this information.");
  if (!navigator.onLine) {
    throw new Error("You are offline. Reconnect to load current customer and loan information.");
  }
  const requestKey = `${view}|${loanType}`;
  const cacheKey = view ? `${APP_DATA_CACHE_KEY}_${view}_${loanType}` : APP_DATA_CACHE_KEY;
  try {
    if (forceRefresh) throw new Error("Fresh data requested");
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
    if (cached && cached.savedAt && Date.now() - cached.savedAt < APP_DATA_CACHE_MAX_AGE_MS && cached.data) {
      return cached.data;
    }
  } catch (_) {
    invalidateAppDataCache();
  }

  if (view) {
    try {
      const baseCache = JSON.parse(sessionStorage.getItem(APP_DATA_CACHE_KEY) || "null");
      if (baseCache && baseCache.savedAt && Date.now() - baseCache.savedAt < APP_DATA_CACHE_MAX_AGE_MS && baseCache.data) {
        const viewData = projectAppDataView(baseCache.data, view);
        if (viewData) return viewData;
      }
    } catch (_) {
      // Fall through to the requested server view if the shared cache is unavailable.
    }
  }

  if (!forceRefresh && appDataRequests.has(requestKey)) return appDataRequests.get(requestKey);
  const request = fetchFreshAppData(view, cacheKey, forceRefresh, loanType);
  if (!forceRefresh) appDataRequests.set(requestKey, request);
  try {
    return await request;
  } finally {
    if (!forceRefresh) appDataRequests.delete(requestKey);
  }
}

async function fetchFreshAppData(view = "", cacheKey = APP_DATA_CACHE_KEY, forceRefresh = false, loanType = "") {
  let lastError = null;
  for (let urlIndex = 0; urlIndex < APPS_SCRIPT_READ_URLS.length; urlIndex++) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const query = `${view ? `view=${encodeURIComponent(view)}&` : ""}${loanType ? `loanType=${encodeURIComponent(loanType)}&` : ""}${forceRefresh ? "refresh=1&" : ""}${appAuthQuery_()}&`;
        const separator = APPS_SCRIPT_READ_URLS[urlIndex].includes("?") ? "&" : "?";
        const controller = new AbortController();
        const timeoutMs = view === "dashboard" ? 15000 : 30000;
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        let response;
        let body;
        try {
          response = await fetch(`${APPS_SCRIPT_READ_URLS[urlIndex]}${separator}${query}t=${Date.now()}-${attempt}`, {
            cache: "no-store",
            signal: controller.signal
          });
          body = await response.text();
        } finally {
          clearTimeout(timeoutId);
        }
        if (!response.ok) throw new Error(`Apps Script returned HTTP ${response.status}`);
        let data;
        try {
          data = JSON.parse(body);
        } catch (_) {
          throw new Error("Apps Script returned a non-JSON response.");
        }
        if (data && data.status === "error") {
          const apiError = new Error(data.message || "The server rejected this request.");
          apiError.code = data.code || "";
          throw apiError;
        }
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), data }));
        } catch (cacheError) {
          console.warn("Could not cache app data in this browser tab.", cacheError);
        }
        if (urlIndex > 0) console.warn("Primary Apps Script URL failed; loaded data from the backup URL.");
        return data;
      } catch (error) {
        if (error.code === "AUTH_REQUIRED") {
          expireAppSession_();
          throw error;
        }
        lastError = error;
      }
    }
  }
  throw lastError || new Error("Could not load data from Apps Script.");
}

function expireAppSession_() {
  ["loanLoggedIn", "loanSessionToken", "loanRole", "loanPermissions", "loanProfileImageUrl"].forEach(key => localStorage.removeItem(key));
  invalidateAppDataCache();
  if (!window.location.pathname.toLowerCase().endsWith("login.html")) {
    window.location.replace("Login.html?auth=expired");
  }
}

function projectAppDataView(data, view) {
  const customers = data.customers || [];
  const collections = data.collections || [];
  if (view === "customer_report") return { customers };
  if (view === "collection_report") return { customers, collections, closed_collections: data.closed_collections || [] };
  if (view === "gold_emi_report") {
    return {
      gold_loans: data.gold_loans || [],
      gold_emi_payments: data.gold_emi_payments || [],
      collections: collections.filter(item => String(item["Loan Type"] || "").trim().toLowerCase() === "gold loan")
    };
  }
  if (view === "rd_customer_details") {
    const rdCustomers = customers.filter(customer => String(customer["Loan Type"] || "").trim().toLowerCase() === "rd loan");
    const rdCustomerIds = new Set(rdCustomers.map(customer => String(customer.ID || customer["Customer ID"] || "").trim()));
    return { customers: rdCustomers, collections: collections.filter(item => rdCustomerIds.has(String(item["Customer ID"] || "").trim())) };
  }
  return null;
}

function invalidateAppDataCache() {
  try {
    Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index))
      .filter(key => key && key.startsWith(APP_DATA_CACHE_KEY))
      .forEach(key => sessionStorage.removeItem(key));
  } catch (_) {
    // Continue with the API write even when browser storage is unavailable.
  }
}

async function postAppData(payload) {
  invalidateAppDataCache();
  const operation = { ...payload };
  delete operation.authToken;
  if (!navigator.onLine) return queueOfflineCreate_(operation);

  appWriteInProgressCount++;
  window.__loanWriteInProgress = true;
  try {
    const authToken = localStorage.getItem("loanSessionToken");
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify(authToken ? { ...operation, authToken } : operation)
    });
    if (response.ok && currentOfflineFormDraftId && isAllowedOfflineCreate_(operation)) {
      try {
        if ((await response.clone().json()).status === "success") await deleteOfflineFormDraft_(currentOfflineFormDraftId);
      } catch (_) {}
    }
    return response;
  } catch (error) {
    if (isAllowedOfflineCreate_(operation)) return queueOfflineCreate_(operation);
    throw error;
  } finally {
    appWriteInProgressCount = Math.max(0, appWriteInProgressCount - 1);
    window.__loanWriteInProgress = appWriteInProgressCount > 0;
    window.dispatchEvent(new Event("app-write-complete"));
  }
}

function isAllowedOfflineCreate_(payload) {
  const action = String(payload?.action || "");
  if (["create", "create_group", "create_gold_loan", "create_indusind_account"].includes(action)) {
    return !String(payload.id || "").trim();
  }
  return action === "save_personal_loan" && !String(payload.id || "").trim();
}

function openOfflineQueueDb_() {
  if (!window.indexedDB) return Promise.reject(new Error("This browser does not support secure offline drafts."));
  if (offlineQueueDbPromise) return offlineQueueDbPromise;
  offlineQueueDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_QUEUE_DB_NAME, OFFLINE_QUEUE_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("operations")) db.createObjectStore("operations", { keyPath: "operationId" });
      if (!db.objectStoreNames.contains("keys")) db.createObjectStore("keys", { keyPath: "keyId" });
      if (!db.objectStoreNames.contains("drafts")) db.createObjectStore("drafts", { keyPath: "draftId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open offline storage."));
    request.onblocked = () => reject(new Error("Offline storage is busy in another tab. Close duplicate app tabs and retry."));
  }).catch(error => { offlineQueueDbPromise = null; throw error; });
  return offlineQueueDbPromise;
}

function getOfflineQueueCryptoKey_(db) {
  return new Promise(async (resolve, reject) => {
    let generatedKey;
    try { generatedKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); }
    catch (error) { reject(new Error("Encrypted offline storage is unavailable in this browser.")); return; }

    const transaction = db.transaction("keys", "readwrite");
    const store = transaction.objectStore("keys");
    const request = store.get("device-key-v1");
    let resultKey;
    request.onsuccess = () => {
      if (request.result?.key) resultKey = request.result.key;
      else {
        resultKey = generatedKey;
        store.put({ keyId: "device-key-v1", key: generatedKey });
      }
    };
    request.onerror = () => reject(request.error || new Error("Could not load the offline encryption key."));
    transaction.oncomplete = () => resolve(resultKey);
    transaction.onerror = () => reject(transaction.error || new Error("Could not store the offline encryption key."));
    transaction.onabort = () => reject(transaction.error || new Error("Offline key storage was interrupted."));
  });
}

function offlineId_() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
    const value = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
    return (char === "x" ? value : (value & 3) | 8).toString(16);
  });
}

async function queueOfflineCreate_(payload) {
  if (!isAllowedOfflineCreate_(payload)) {
    throw new Error("Offline sync currently supports new customer, loan, and account records only. Payments, edits, and deletes need an internet connection.");
  }
  if (!localStorage.getItem("loanSessionToken")) throw new Error("Offline sync needs the updated Apps Script deployment and a fresh online sign-in. Connect and sign in before saving offline drafts.");
  if (!window.crypto?.subtle) throw new Error("Encrypted offline storage is unavailable in this browser.");

  const db = await openOfflineQueueDb_();
  const existing = await readOfflineQueueItems_();
  if (existing.length >= 100) throw new Error("The offline queue is full. Connect and sync your saved records before adding more.");

  const key = await getOfflineQueueCryptoKey_(db);
  const operationId = offlineId_();
  let owner = "";
  try { owner = String(JSON.parse(localStorage.getItem("loanAuth") || "{}").username || "").trim(); } catch (_) {}
  if (!owner) throw new Error("Could not confirm the signed-in account for this offline record.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  const record = {
    operationId,
    owner,
    action: String(payload.action),
    state: "pending",
    createdAt: Date.now(),
    attempts: 0,
    iv: iv.buffer,
    ciphertext,
    lastError: ""
  };

  await new Promise((resolve, reject) => {
    const transaction = db.transaction("operations", "readwrite");
    transaction.objectStore("operations").add(record);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not save the encrypted offline record."));
    transaction.onabort = () => reject(transaction.error || new Error("Offline record could not be saved."));
  });
  if (currentOfflineFormDraftId) {
    try { await deleteOfflineFormDraft_(currentOfflineFormDraftId); }
    catch (error) { console.warn("The offline draft could not be cleared after queueing.", error); }
  }
  window.__offlineQueueSuccessNotice = { at: Date.now() };
  window.dispatchEvent(new CustomEvent("app-offline-queue-changed"));
  return new Response(JSON.stringify({ status: "success", queued: true, operationId }), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
}

async function readOfflineQueueItems_() {
  const db = await openOfflineQueueDb_();
  return new Promise((resolve, reject) => {
    const request = db.transaction("operations", "readonly").objectStore("operations").getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error("Could not read the offline queue."));
  });
}

async function updateOfflineQueueItem_(operationId, changes) {
  const db = await openOfflineQueueDb_();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("operations", "readwrite");
    const store = transaction.objectStore("operations");
    const request = store.get(operationId);
    request.onsuccess = () => { if (request.result) store.put({ ...request.result, ...changes }); };
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not update offline queue status."));
  });
}

async function deleteOfflineQueueItem_(operationId) {
  const db = await openOfflineQueueDb_();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("operations", "readwrite");
    transaction.objectStore("operations").delete(operationId);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not remove the offline record."));
  });
}

function offlineDraftFields_(form) {
  const counts = new Map();
  return Array.from(form.elements).filter(field => {
    const type = String(field.type || "").toLowerCase();
    return (field.name || field.id) && !["hidden", "file", "submit", "reset", "button", "image", "password"].includes(type) && !field.disabled;
  }).map(field => {
    const key = field.name || field.id;
    const occurrence = counts.get(key) || 0;
    counts.set(key, occurrence + 1);
    return { key, occurrence, type: String(field.type || "text").toLowerCase(), value: ["checkbox", "radio"].includes(field.type) ? field.checked : field.value };
  });
}

async function saveOfflineFormDraft_(form) {
  if (!currentOfflineFormDraftId || navigator.onLine) return;
  try {
    const db = await openOfflineQueueDb_();
    const key = await getOfflineQueueCryptoKey_(db);
    const owner = String(JSON.parse(localStorage.getItem("loanAuth") || "{}").username || "").trim();
    const draft = { fields: offlineDraftFields_(form), hasFiles: Array.from(form.querySelectorAll('input[type="file"]')).some(input => input.files?.length), owner };
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(draft)));
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("drafts", "readwrite");
      transaction.objectStore("drafts").put({ draftId: currentOfflineFormDraftId, iv: iv.buffer, ciphertext, updatedAt: Date.now() });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Could not autosave the offline form."));
    });
    document.documentElement.dataset.offlineDraftSaved = "true";
  } catch (error) {
    console.warn("Could not autosave the encrypted offline form draft.", error);
  }
}

async function readOfflineFormDraft_(draftId) {
  const db = await openOfflineQueueDb_();
  const record = await new Promise((resolve, reject) => {
    const request = db.transaction("drafts", "readonly").objectStore("drafts").get(draftId);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not load the saved form draft."));
  });
  if (!record) return null;
  const key = await getOfflineQueueCryptoKey_(db);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(record.iv) }, key, record.ciphertext);
  return JSON.parse(new TextDecoder().decode(plaintext));
}

async function deleteOfflineFormDraft_(draftId) {
  if (!draftId) return;
  const db = await openOfflineQueueDb_();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction("drafts", "readwrite");
    transaction.objectStore("drafts").delete(draftId);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not remove the saved form draft."));
  });
  document.documentElement.dataset.offlineDraftSaved = "false";
}

async function startOfflineFormDraft_(form) {
  if (!form) return;
  currentOfflineFormDraftId = `${location.pathname}${location.search}`;
  try {
    const saved = await readOfflineFormDraft_(currentOfflineFormDraftId);
    if (saved) {
      const currentUser = String(JSON.parse(localStorage.getItem("loanAuth") || "{}").username || "").trim();
      if (currentUser && currentUser.toLowerCase() === String(saved.owner || "").toLowerCase()) {
        if (window.confirm("An encrypted unsaved form is available on this device. Restore it?")) {
          const occurrences = new Map();
          Array.from(form.elements).forEach(field => {
            const key = field.name || field.id;
            const occurrence = occurrences.get(key) || 0;
            occurrences.set(key, occurrence + 1);
            const item = saved.fields.find(value => value.key === key && value.occurrence === occurrence);
            if (!item) return;
            if (["checkbox", "radio"].includes(item.type)) field.checked = Boolean(item.value);
            else if (field.tagName === "SELECT" && item.value && !Array.from(field.options).some(option => option.value === String(item.value))) {
              field.add(new Option(String(item.value), String(item.value)));
              field.value = String(item.value);
            } else field.value = item.value;
          });
          if (saved.hasFiles && typeof showToast === "function") showToast("Form fields restored. Select the photos again; browsers do not restore file inputs.", "warning");
        } else {
          await deleteOfflineFormDraft_(currentOfflineFormDraftId);
        }
      }
    }
  } catch (error) {
    console.warn("Could not restore the encrypted offline form draft.", error);
  }

  let saveTimer = 0;
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveOfflineFormDraft_(form), 350);
  };
  form.addEventListener("input", scheduleSave);
  form.addEventListener("change", scheduleSave);
  form.addEventListener("reset", () => setTimeout(() => deleteOfflineFormDraft_(currentOfflineFormDraftId), 0));
  window.addEventListener("offline", () => saveOfflineFormDraft_(form));
  window.addEventListener("pagehide", () => saveOfflineFormDraft_(form));
}

window.startOfflineFormDraft = startOfflineFormDraft_;

async function syncOneOfflineOperation_(record) {
  const db = await openOfflineQueueDb_();
  const key = await getOfflineQueueCryptoKey_(db);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(record.iv) }, key, record.ciphertext);
  const payload = JSON.parse(new TextDecoder().decode(plaintext));
  const authToken = localStorage.getItem("loanSessionToken");
  if (!authToken) throw new Error("Sign in again before syncing offline records.");
  let currentUser = "";
  try { currentUser = String(JSON.parse(localStorage.getItem("loanAuth") || "{}").username || "").trim(); } catch (_) {}
  if (!currentUser || currentUser.toLowerCase() !== String(record.owner || "").toLowerCase()) {
    await updateOfflineQueueItem_(record.operationId, { state: "needs-review", lastError: "Sign in with the account that created this offline record before syncing it." });
    return { status: "needs-review", operationId: record.operationId };
  }

  await updateOfflineQueueItem_(record.operationId, { state: "processing", attempts: (record.attempts || 0) + 1, lastError: "" });
  let response;
  try {
    response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ action: "sync_offline_operation", operationId: record.operationId, payload, authToken, username: currentUser })
    });
  } catch (error) {
    await updateOfflineQueueItem_(record.operationId, { state: "pending", lastError: "Network unavailable; will retry." });
    throw error;
  }

  let result;
  try { result = await response.json(); }
  catch (_) { result = { status: "error", code: "INVALID_RESPONSE", message: "The sync server returned an unreadable response." }; }

  if (response.ok && result.status === "success") {
    await deleteOfflineQueueItem_(record.operationId);
    return { status: "synced", operationId: record.operationId };
  }
  if (result.code === "SYNC_UNCERTAIN") {
    await updateOfflineQueueItem_(record.operationId, { state: "needs-review", lastError: result.message || "Server outcome needs review." });
  } else {
    await updateOfflineQueueItem_(record.operationId, { state: "failed", lastError: result.message || "The server rejected this record." });
  }
  return { status: result.code === "SYNC_UNCERTAIN" ? "needs-review" : "failed", operationId: record.operationId, message: result.message };
}

function syncOfflineQueue(options = {}) {
  if (!navigator.onLine) return Promise.resolve({ synced: 0, remaining: true });
  if (offlineQueueSyncPromise) return offlineQueueSyncPromise;
  offlineQueueSyncPromise = (async () => {
    const items = (await readOfflineQueueItems_()).sort((a, b) => a.createdAt - b.createdAt);
    let synced = 0;
    for (const item of items) {
      if (item.state === "needs-review" || (item.state === "failed" && !options.retryFailed)) continue;
      try {
        const result = await syncOneOfflineOperation_(item);
        if (result.status === "synced") synced++;
        if (result.status === "needs-review" || result.status === "failed") {
          window.dispatchEvent(new CustomEvent("app-offline-queue-changed"));
          continue;
        }
      } catch (error) {
        if (typeof showToast === "function") showToast(error.message || "Offline records are saved and will sync when the connection is available.", "warning");
        break;
      }
    }
    const remaining = (await readOfflineQueueItems_()).length > 0;
    window.dispatchEvent(new CustomEvent("app-offline-queue-changed"));
    if (synced && typeof showToast === "function") showToast(`${synced} offline record${synced === 1 ? "" : "s"} synced successfully.`, "success");
    return { synced, remaining };
  })().finally(() => { offlineQueueSyncPromise = null; });
  return offlineQueueSyncPromise;
}

window.getOfflineQueueItems = readOfflineQueueItems_;
window.syncOfflineQueue = syncOfflineQueue;
window.removeOfflineQueueItem = deleteOfflineQueueItem_;

async function syncPrintLogoSettings() {
  try {
    const settings = await fetchAppData("app_settings");
    if (settings.storage !== "database" || !settings.logos) return;
    const logoKeys = { indusind: "indusindBankLogoDataUrl", gold: "goldPrintLogoDataUrl", rd: "rdPrintLogoDataUrl" };
    Object.entries(logoKeys).forEach(([key, storageKey]) => {
      const logoUrl = settings.logos[key];
      if (logoUrl) localStorage.setItem(storageKey, logoUrl);
      else localStorage.removeItem(storageKey);
    });
  } catch (error) {
    console.warn("Could not load saved print logo settings.", error);
  }
}

async function saveAppLogoToDatabase(logoKey, file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the selected logo image."));
    reader.readAsDataURL(file);
  });
  const response = await postAppData({
    action: "save_app_logo",
    logoKey,
    logoBase64: dataUrl.split(",")[1] || "",
    logoMimeType: file.type,
    logoName: file.name
  });
  const result = await response.json();
  if (!response.ok || result.status !== "success" || !result.logoUrl) throw new Error(result.message || "Could not save the logo.");
  const storageKey = { indusind: "indusindBankLogoDataUrl", gold: "goldPrintLogoDataUrl", rd: "rdPrintLogoDataUrl" }[logoKey];
  sessionStorage.removeItem(`${APP_DATA_CACHE_KEY}_app_settings`);
  const savedSettings = await fetchAppData("app_settings", true);
  const savedUrl = savedSettings.logos?.[logoKey];
  if (!savedUrl) throw new Error("The image uploaded, but its logo setting was not found in the database.");
  if (storageKey) localStorage.setItem(storageKey, savedUrl);
  return savedUrl;
}

async function deleteAppLogoFromDatabase(logoKey) {
  const response = await postAppData({ action: "delete_app_logo", logoKey });
  const result = await response.json();
  if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not remove the logo.");
  const storageKey = { indusind: "indusindBankLogoDataUrl", gold: "goldPrintLogoDataUrl", rd: "rdPrintLogoDataUrl" }[logoKey];
  sessionStorage.removeItem(`${APP_DATA_CACHE_KEY}_app_settings`);
  const savedSettings = await fetchAppData("app_settings", true);
  if (savedSettings.logos?.[logoKey]) throw new Error("The logo setting is still present in the database.");
  if (storageKey) localStorage.removeItem(storageKey);
}

function setImageSourceWithFallback(image, source) {
  if (!image || !source) return;
  const url = String(source);
  const match = url.match(/[?&]id=([^&]+)/i) || url.match(/\/d\/([^/?]+)/i);
  let candidates = [url];
  if (match) {
    let fileId = match[1];
    try { fileId = decodeURIComponent(fileId); } catch (_) {}
    const encodedId = encodeURIComponent(fileId);
    candidates = [
      `https://drive.google.com/thumbnail?id=${encodedId}&sz=w1000`,
      `https://lh3.googleusercontent.com/d/${encodedId}=w1000`,
      `https://drive.google.com/uc?export=view&id=${encodedId}`,
      url
    ];
  }
  let index = 0;
  image.onerror = () => {
    index++;
    if (index < candidates.length) image.src = candidates[index];
    else image.dispatchEvent(new Event("appimagesourceerror"));
  };
  image.src = candidates[0];
}

function applyProfilePhotoToSidebar_(source) {
  const avatar = document.querySelector(".sidebar-account .account-avatar");
  const image = avatar?.querySelector(".account-avatar-image");
  if (!avatar || !image) return;
  image.addEventListener("appimagesourceerror", () => {
    image.hidden = true;
    avatar.classList.remove("has-photo");
  }, { once: true });
  if (!source) {
    image.removeAttribute("src");
    image.hidden = true;
    avatar.classList.remove("has-photo");
    return;
  }
  image.hidden = false;
  avatar.classList.add("has-photo");
  setImageSourceWithFallback(image, source);
}

// App-wide floating notifications. Existing alert() calls are redirected here so
// users never get a blocking browser popup for routine save/error/delete messages.
function showToast(message, type = "auto") {
  let container = document.getElementById("app-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "app-toast-container";
    document.body.appendChild(container);

    const style = document.createElement("style");
    style.id = "app-toast-styles";
    style.textContent = `
      #app-toast-container { position: fixed; top: 22px; right: 22px; z-index: 10000; display: flex; flex-direction: column; gap: 10px; width: min(360px, calc(100vw - 32px)); pointer-events: none; }
      .app-toast { display: flex; align-items: flex-start; gap: 10px; padding: 14px 16px; border-radius: 10px; color: #fff; font: 600 14px/1.45 'Plus Jakarta Sans', Arial, sans-serif; box-shadow: 0 12px 28px rgba(15, 23, 42, .24); transform: translateX(calc(100% + 30px)); opacity: 0; transition: transform .32s ease, opacity .32s ease; pointer-events: auto; }
      .app-toast.show { transform: translateX(0); opacity: 1; }
      .app-toast.success { background: #059669; }
      .app-toast.delete, .app-toast.error { background: #dc2626; }
      .app-toast.warning { background: #d97706; }
      .app-toast.info { background: #2563eb; }
      .app-toast button { margin-left: auto; padding: 0; border: 0; background: transparent; color: inherit; cursor: pointer; font-size: 18px; line-height: 1; }
    `;
    document.head.appendChild(style);
  }

  const text = String(message || "");
  const normalized = text.toLowerCase();
  if (type === "auto") {
    if (normalized.includes("deleted") || normalized.includes("delete ")) type = "delete";
    else if (/(error|failed|incorrect|wrong|invalid|must|could not|not found|network|exceed)/.test(normalized)) type = "error";
    else if (/(warning|already|duplicate|please select)/.test(normalized)) type = "warning";
    else if (/(success|saved|updated|collected|re-opened|archived|submitted)/.test(normalized)) type = "success";
    else type = "info";
  }

  const icons = { success: "fa-circle-check", delete: "fa-trash-can", error: "fa-circle-xmark", warning: "fa-triangle-exclamation", info: "fa-circle-info" };
  const toast = document.createElement("div");
  toast.className = `app-toast ${type}`;
  toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}" aria-hidden="true"></i><span></span><button type="button" aria-label="Close notification">&times;</button>`;
  toast.querySelector("span").textContent = text;
  const removeToast = () => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 350);
  };
  toast.querySelector("button").addEventListener("click", removeToast);
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("show"));
  setTimeout(removeToast, 4500);
}

window.showToast = showToast;
window.alert = function (message) {
  const queued = window.__offlineQueueSuccessNotice;
  const text = String(message || "");
  if (queued && Date.now() - queued.at < 15000 && /saved successfully|saved to the database|customer saved successfully/i.test(text)) {
    window.__offlineQueueSuccessNotice = null;
    showToast("Saved encrypted on this device. It will sync after you reconnect.", "warning");
    return;
  }
  showToast(message);
};

function enforceLightMode() {
  document.documentElement.dataset.theme = "light";
  document.getElementById("app-theme-toggle")?.remove();
  document.querySelector('link[data-app-theme="true"]')?.remove();
  try {
    localStorage.removeItem("loanAppTheme");
  } catch (_) {
    // The light theme still applies for this page if storage is unavailable.
  }
}

// Shared animated loading screen for every page that includes common.js.
function addPageLoader() {
  if (document.getElementById("app-page-loader")) return;

  const style = document.createElement("style");
  style.id = "app-page-loader-styles";
  style.textContent = `
    #app-page-loader { position: fixed; inset: 0; z-index: 20000; display: grid; place-items: center; background: radial-gradient(ellipse at 50% 42%, #163c68 0%, #0b1930 48%, #07111f 100%); color: #fff; opacity: 1; visibility: visible; transition: opacity .35s ease, visibility .35s ease; }
    #app-page-loader.is-hidden { opacity: 0; visibility: hidden; pointer-events: none; }
    #app-page-loader .loader-card { display: grid; justify-items: center; gap: 18px; padding: 28px 38px; text-align: center; }
    #app-page-loader .loader-mark { position: relative; display: grid; place-items: center; width: 76px; height: 76px; border: 1px solid rgba(255,255,255,.16); border-radius: 24px; background: linear-gradient(145deg, rgba(255,255,255,.16), rgba(255,255,255,.04)); box-shadow: 0 18px 55px rgba(0,0,0,.28); }
    #app-page-loader .loader-mark::before { content: ""; position: absolute; inset: -6px; border: 2px solid transparent; border-top-color: #73e0c0; border-right-color: rgba(115,224,192,.35); border-radius: 29px; animation: app-loader-spin .9s linear infinite; }
    #app-page-loader .loader-mark i { color: #a9f3de; font-size: 29px; }
    #app-page-loader .loader-title { margin: 0; font: 800 16px/1.3 'Plus Jakarta Sans', Arial, sans-serif; letter-spacing: .13em; }
    #app-page-loader .loader-caption { margin: 7px 0 0; color: #a9b9ce; font: 500 13px/1.4 'Plus Jakarta Sans', Arial, sans-serif; }
    #app-page-loader .loader-dots { display: flex; gap: 6px; margin-top: 2px; }
    #app-page-loader .loader-dots span { width: 6px; height: 6px; border-radius: 50%; background: #73e0c0; animation: app-loader-pulse 1s ease-in-out infinite; }
    #app-page-loader .loader-dots span:nth-child(2) { animation-delay: .15s; }
    #app-page-loader .loader-dots span:nth-child(3) { animation-delay: .3s; }
    @keyframes app-loader-spin { to { transform: rotate(360deg); } }
    @keyframes app-loader-pulse { 0%, 60%, 100% { opacity: .35; transform: translateY(0); } 30% { opacity: 1; transform: translateY(-4px); } }
    @media (prefers-reduced-motion: reduce) { #app-page-loader *, #app-page-loader::before { animation-duration: 2s !important; } }
  `;
  document.head.appendChild(style);

  const loader = document.createElement("div");
  loader.id = "app-page-loader";
  loader.setAttribute("role", "status");
  loader.setAttribute("aria-live", "polite");
  loader.innerHTML = `<div class="loader-card"><div class="loader-mark"><i class="fa-solid fa-hand-holding-dollar" aria-hidden="true"></i></div><div><p class="loader-title">LOAN MANAGEMENT</p><p class="loader-caption">Preparing your workspace</p></div><div class="loader-dots" aria-hidden="true"><span></span><span></span><span></span></div></div>`;
  document.body.appendChild(loader);

  const startedAt = Date.now();
  let hideScheduled = false;
  const hideLoader = () => {
    if (hideScheduled) return;
    hideScheduled = true;
    setTimeout(() => loader.classList.add("is-hidden"), Math.max(0, 650 - (Date.now() - startedAt)));
  };
  if (document.readyState === "complete") hideLoader();
  else window.addEventListener("load", hideLoader, { once: true });
  // Avoid a stuck overlay when a third-party asset never finishes loading.
  setTimeout(hideLoader, 5000);
}

document.addEventListener("DOMContentLoaded", function () {
  enforceLightMode();
  addPageLoader();
  const flashToastMessage = sessionStorage.getItem("appFlashToast");
  if (flashToastMessage) {
    sessionStorage.removeItem("appFlashToast");
    showToast(flashToastMessage, "success");
  }
  requireLogin(); // সবার আগে লগইন চেক
  addAccountMenu();
  addMobileMenuToggle();
  addGroupLoanMenu();
  addGoldLoanSettingMenuLink_();
  addGoldReturnMenuLink_();
  addIndusindAccountMenu();
  addPersonalLoanMenu();
  setGroupPageContext();
  loadCustomLoanTypes();
  applyAppPermissionUi_();
  syncPrintLogoSettings();

  // সাইডবার সাবমেনু খোলা/বন্ধ
  const submenuToggles = document.querySelectorAll(".submenu-toggle");
  submenuToggles.forEach((toggle) => {
    toggle.addEventListener("click", function (e) {
      e.preventDefault();
      const parent = this.parentElement;
      document.querySelectorAll(".nav-item.has-submenu.open").forEach((item) => {
        if (item !== parent) item.classList.remove("open");
      });
      const isOpen = parent.classList.toggle("open");
      this.setAttribute("aria-expanded", String(isOpen));
    });
  });

  // লেবেলের (*) লাল করা
  const colorRequiredStars = root => {
    const labels = root.matches?.("label") ? [root] : [...(root.querySelectorAll?.("label") || [])];
    labels.forEach(label => {
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT, {
        acceptNode: node => node.nodeValue.includes("*") && !node.parentElement?.closest(".common-required-star, .gold-required-star") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(node => {
        const parts = node.nodeValue.split("*");
        const fragment = document.createDocumentFragment();
        parts.forEach((part, index) => {
          if (part) fragment.append(document.createTextNode(part));
          if (index < parts.length - 1) {
            const star = document.createElement("span");
            star.className = "common-required-star";
            star.textContent = "*";
            fragment.append(star);
          }
        });
        node.replaceWith(fragment);
      });
    });
  };
  const requiredStarStyle = document.createElement("style");
  requiredStarStyle.textContent = ".common-required-star { color:#ef4444 !important; font-weight:800; }";
  document.head.append(requiredStarStyle);
  colorRequiredStars(document);
  new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType === Node.ELEMENT_NODE) colorRequiredStars(node);
    else if (node.nodeType === Node.TEXT_NODE && node.parentElement?.closest("label")) colorRequiredStars(node.parentElement.closest("label"));
  }))).observe(document.body, { childList: true, subtree: true, characterData: true });
});

function addPersonalLoanMenu() {
  const navMenu = document.querySelector(".sidebar .nav-menu");
  if (!navMenu || navMenu.querySelector('[data-personal-loan-menu="true"]')) return;
  const item = document.createElement("li");
  item.className = "nav-item has-submenu";
  item.dataset.personalLoanMenu = "true";
  item.innerHTML = '<a href="#" class="nav-link submenu-toggle" aria-expanded="false"><i class="fa-solid fa-hand-holding-dollar"></i> Personal Loan <i class="fa-solid fa-chevron-down arrow"></i></a><ul class="submenu"><li><a href="PersonalLoanEntry.html">Personal Loan Customer Entry</a></li><li><a href="PersonalLoanDetails.html">Personal Loan Customer Details</a></li><li><a href="PersonalLoanEMI.html">Pay Personal Loan</a></li><li><a href="PersonalLoanReport.html">Personal Loan Report</a></li></ul>';
  const link = item.querySelector('a[href="PersonalLoanEntry.html"]');
  const detailsLink = item.querySelector('a[href="PersonalLoanDetails.html"]');
  const emiLink = item.querySelector('a[href="PersonalLoanEMI.html"]');
  const reportLink = item.querySelector('a[href="PersonalLoanReport.html"]');
  const isEntry = window.location.pathname.toLowerCase().endsWith("personalloanentry.html");
  const isDetails = window.location.pathname.toLowerCase().endsWith("personalloandetails.html");
  const isEmi = window.location.pathname.toLowerCase().endsWith("personalloanemi.html");
  const isReport = window.location.pathname.toLowerCase().endsWith("personalloanreport.html");
  if (isEntry || isDetails || isEmi || isReport) {
    (isEntry ? link : isDetails ? detailsLink : isEmi ? emiLink : reportLink).classList.add("active"); item.classList.add("open");
    item.querySelector(":scope > .nav-link").setAttribute("aria-expanded", "true");
  }
  navMenu.appendChild(item);
}

function addGroupLoanMenu() {
  const navMenu = document.querySelector(".sidebar .nav-menu");
  if (!navMenu || navMenu.querySelector('[data-group-loan-menu="true"]')) return;

  // Give Group Loan its own entry workflow instead of listing it as a generic loan type.
  const loanList = document.getElementById("sidebar-loan-list");
  if (loanList) {
    Array.from(loanList.querySelectorAll("a")).forEach(link => {
      if (link.textContent.trim().toLowerCase() === "group loan") link.closest("li")?.remove();
    });
  }

  const item = document.createElement("li");
  item.className = "nav-item has-submenu";
  item.dataset.groupLoanMenu = "true";
  item.innerHTML = `
    <a href="#" class="nav-link submenu-toggle" aria-expanded="false">
      <i class="fa-solid fa-people-group"></i> Group Loan <i class="fa-solid fa-chevron-down arrow"></i>
    </a>
    <ul class="submenu"><li><a href="CustomerEntry.html?mode=group">Group Entry</a></li><li><a href="GroupDetails.html">Group Details</a></li></ul>`;
  const goldLoanItem = Array.from(navMenu.children).find(child => child.querySelector('a[href="GoldLoanEntry.html"]'));
  const reportItem = navMenu.querySelector('a[href="Report.html"]')?.closest("li");
  navMenu.insertBefore(item, goldLoanItem || reportItem || null);
}

function addGoldLoanSettingMenuLink_() {
  const goldEntry = document.querySelector('.sidebar a[href="GoldLoanEntry.html"]');
  const submenu = goldEntry?.closest(".nav-item")?.querySelector(":scope > .submenu");
  if (!submenu || submenu.querySelector('a[href="GoldLoanSetting.html"]')) return;
  const item = document.createElement("li");
  item.innerHTML = '<a href="GoldLoanSetting.html">Gold Loan Setting</a>';
  const link = item.querySelector("a");
  const isSettingsPage = window.location.pathname.toLowerCase().endsWith("goldloansetting.html");
  if (isSettingsPage) {
    link.classList.add("active");
    item.closest(".nav-item")?.classList.add("open");
    goldEntry.closest(".nav-item")?.classList.add("open");
    goldEntry.closest(".nav-item")?.querySelector(":scope > .nav-link")?.setAttribute("aria-expanded", "true");
  }
  submenu.appendChild(item);
}

function addGoldReturnMenuLink_() {
  const goldEntry = document.querySelector('.sidebar a[href="GoldLoanEntry.html"]');
  const submenu = goldEntry?.closest(".nav-item")?.querySelector(":scope > .submenu");
  if (!submenu) return;
  const currentPath = window.location.pathname.toLowerCase();
  const parentMenu = goldEntry.closest(".nav-item");
  const markActive = link => {
    link.classList.add("active");
    parentMenu?.classList.add("open");
    parentMenu?.querySelector(":scope > .nav-link")?.setAttribute("aria-expanded", "true");
  };
  if (!submenu.querySelector('a[href="GoldLoanReturn.html"]')) {
    const item = document.createElement("li");
    item.innerHTML = '<a href="GoldLoanReturn.html">Gold Return</a>';
    submenu.appendChild(item);
  }
  if (!submenu.querySelector('a[href="GoldLoanReturnHistory.html"]')) {
    const historyItem = document.createElement("li");
    historyItem.innerHTML = '<a href="GoldLoanReturnHistory.html">Gold Return History</a>';
    submenu.appendChild(historyItem);
  }
  if (currentPath.endsWith("goldloanreturn.html")) markActive(submenu.querySelector('a[href="GoldLoanReturn.html"]'));
  if (currentPath.endsWith("goldloanreturnhistory.html")) markActive(submenu.querySelector('a[href="GoldLoanReturnHistory.html"]'));
}

function addIndusindAccountMenu() {
  const navMenu = document.querySelector(".sidebar .nav-menu");
  if (!navMenu || navMenu.querySelector('[data-indusind-account-menu="true"]')) return;

  const item = document.createElement("li");
  item.className = "nav-item has-submenu";
  item.dataset.indusindAccountMenu = "true";
  item.innerHTML = `
    <a href="#" class="nav-link submenu-toggle" aria-expanded="false">
      <i class="fa-solid fa-building-columns"></i> Indusind Account <i class="fa-solid fa-chevron-down arrow"></i>
    </a>
    <ul class="submenu"><li><a href="IndusindAccountEntry.html">New Account Entry</a></li><li><a href="IndusindAccountDetails.html">Account Detail</a></li></ul>`;

  const accountEntryLink = item.querySelector('a[href="IndusindAccountEntry.html"]');
  const accountDetailsLink = item.querySelector('a[href="IndusindAccountDetails.html"]');
  const currentPath = window.location.pathname.toLowerCase();
  if (currentPath.endsWith("indusindaccountentry.html")) {
    accountEntryLink.classList.add("active");
    item.classList.add("open");
    item.querySelector(":scope > .nav-link")?.setAttribute("aria-expanded", "true");
  } else if (currentPath.endsWith("indusindaccountdetails.html")) {
    accountDetailsLink.classList.add("active");
    item.classList.add("open");
    item.querySelector(":scope > .nav-link")?.setAttribute("aria-expanded", "true");
  }
  navMenu.appendChild(item);
}

function setGroupPageContext() {
  const params = new URLSearchParams(window.location.search);
  const isGroupEntry = params.get("mode") === "group" && window.location.pathname.toLowerCase().endsWith("customerentry.html");
  const isGroupDetails = window.location.pathname.toLowerCase().endsWith("groupdetails.html");
  if (!isGroupEntry && !isGroupDetails) return;

  if (isGroupEntry) {
    const heading = document.getElementById("form-title");
    if (heading) heading.textContent = "Group Entry Form";
    document.title = "Group Entry - Loan Management";
    const loanType = document.getElementById("loanTypeSelect");
    if (loanType) loanType.value = "Group Loan";
    const submitButton = document.getElementById("submit-btn");
    if (submitButton) submitButton.textContent = "Save Group Customer";
  }
  if (isGroupDetails) document.title = "Group Details - Loan Management";

  const groupLink = Array.from(document.querySelectorAll('[data-group-loan-menu="true"] .submenu a'))
    .find(link => isGroupEntry ? link.href.includes("mode=group") : link.href.endsWith("GroupDetails.html"));
  if (groupLink) {
    groupLink.classList.add("active");
    groupLink.closest(".nav-item")?.classList.add("open");
    groupLink.closest(".nav-item")?.querySelector(":scope > .nav-link")?.setAttribute("aria-expanded", "true");
  }
}

function requireLogin() {
  const isLoginPage = window.location.pathname.toLowerCase().includes("login.html");
  if (localStorage.getItem("loanLoggedIn") !== "true" && !isLoginPage) {
    window.location.replace("Login.html");
  }
}

function applyAppPermissionUi_() {
  if (localStorage.getItem("loanLoggedIn") !== "true") return;
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  let route = null;
  if (path.endsWith("dashboard.html")) route = ["dashboard", "view"];
  else if (path.endsWith("customerentry.html")) route = params.get("mode") === "group" ? ["group", "create"] : ["rd", "create"];
  else if (path.endsWith("customerdetails.html")) route = [appLoanModule_(params.get("loan") || "RD Loan"), "view"];
  else if (path.endsWith("customeredit.html")) {
    let editModule = "rd";
    try { editModule = appLoanModule_(JSON.parse(sessionStorage.getItem("editCustomerData") || "{}")["Loan Type"] || (sessionStorage.getItem("editCustomerSheet") === "Group_Customers" ? "Group Loan" : "RD Loan")); } catch (_) {}
    route = sessionStorage.getItem("reopenCustomerLoan") === "true" ? [editModule, "reopen"] : [editModule, "edit"];
  }
  else if (path.endsWith("groupdetails.html")) route = ["group", "view"];
  else if (path.endsWith("goldloansetting.html")) route = ["gold", "edit"];
  else if (path.endsWith("goldloanentry.html")) route = params.has("edit") ? ["gold", "edit"] : ["gold", "create"];
  else if (path.endsWith("goldloandetails.html") || path.endsWith("goldloanemi.html") || path.endsWith("goldloanreturn.html") || path.endsWith("goldloanreturnhistory.html")) route = ["gold", "view"];
  else if (path.endsWith("personalloanentry.html")) route = params.has("edit") ? ["personal", "edit"] : ["personal", "create"];
  else if (path.endsWith("personalloandetails.html") || path.endsWith("personalloanpayments.html")) route = ["personal", "view"];
  else if (path.endsWith("indusindaccountentry.html")) route = params.has("id") ? ["indusind", "edit"] : ["indusind", "create"];
  else if (path.endsWith("indusindaccountdetails.html")) route = ["indusind", "view"];
  else if (path.endsWith("goldloanreport.html")) route = ["gold", "view"];
  else if (path.endsWith("personalloanreport.html")) route = ["personal", "view"];
  else if (path.endsWith("collectionreport.html") || path.endsWith("customerreport.html") || path.endsWith("report.html")) route = ["reports", "view"];
  if (route && !hasAppPermission(route[0], route[1])) {
    const fallbacks = [
      [["rd", "view"], "CustomerDetails.html?loan=RD%20Loan"],
      [["group", "view"], "GroupDetails.html"],
      [["gold", "view"], "GoldLoanDetails.html"],
      [["personal", "view"], "PersonalLoanDetails.html"],
      [["indusind", "view"], "IndusindAccountDetails.html"],
      [["reports", "view"], "CollectionReport.html"],
      [["rd", "create"], "CustomerEntry.html"],
      [["group", "create"], "CustomerEntry.html?mode=group"],
      [["gold", "create"], "GoldLoanEntry.html"],
      [["personal", "create"], "PersonalLoanEntry.html"],
      [["indusind", "create"], "IndusindAccountEntry.html"]
    ];
    const next = fallbacks.find(item => hasAppPermission(item[0][0], item[0][1]));
    window.location.replace(next ? next[1] : "Login.html?permission=denied");
    return;
  }
  document.querySelectorAll(".sidebar a[href]").forEach(link => {
    const href = link.getAttribute("href") || "";
    const target = href.toLowerCase();
    let needed = null;
    if (target.startsWith("dashboard.html")) needed = ["dashboard", "view"];
    else if (target.startsWith("goldloansetting.html")) needed = ["gold", "edit"];
    else if (target.startsWith("customerentry.html")) needed = target.includes("mode=group") ? ["group", "create"] : ["rd", "create"];
    else if (target.startsWith("customerdetails.html")) {
      const linkParams = new URL(link.href).searchParams;
      needed = [appLoanModule_(linkParams.get("loan") || "RD Loan"), linkParams.get("mode") === "collect" ? "collect" : "view"];
    }
    else if (target.startsWith("groupdetails.html")) needed = ["group", "view"];
    else if (target.startsWith("goldloanemi.html")) needed = ["gold", "collect"];
    else if (target.startsWith("goldloanreport.html")) needed = ["gold", "view"];
    else if (target.startsWith("goldloanentry.html")) needed = ["gold", new URL(link.href).searchParams.has("edit") ? "edit" : "create"];
    else if (target.startsWith("goldloan")) needed = ["gold", "view"];
    else if (target.startsWith("personalloanemi.html")) needed = ["personal", "collect"];
    else if (target.startsWith("personalloanreport.html")) needed = ["personal", "view"];
    else if (target.startsWith("personalloanentry.html")) needed = ["personal", new URL(link.href).searchParams.has("edit") ? "edit" : "create"];
    else if (target.startsWith("personalloan")) needed = ["personal", "view"];
    else if (target.startsWith("indusindaccountentry.html")) needed = ["indusind", new URL(link.href).searchParams.has("id") ? "edit" : "create"];
    else if (target.startsWith("indusindaccount")) needed = ["indusind", "view"];
    else if (/report\.html/i.test(target)) needed = ["reports", "view"];
    else if (target.startsWith("settings.html")) needed = ["settings", "view"];
    if (needed && !hasAppPermission(needed[0], needed[1])) link.closest("li")?.remove();
  });
  document.querySelectorAll(".sidebar .nav-item.has-submenu").forEach(item => {
    const submenu = item.querySelector(":scope > .submenu");
    if (submenu && !submenu.querySelector("a[href]")) item.remove();
  });
  if (!hasAppPermission("settings", "view")) {
    document.querySelectorAll(".sidebar .account-action[title='Settings']").forEach(button => button.remove());
  }
  if (path.endsWith("settings.html") && !hasAppPermission("settings", "manage")) {
    document.querySelectorAll(".indusind-logo-settings").forEach(card => { card.hidden = true; });
  }
}

function addAccountMenu() {
  const sidebar = document.querySelector(".sidebar");
  if (!sidebar || sidebar.querySelector(".sidebar-account")) return;

  if (!document.querySelector('link[href^="css/account-menu.css"]')) {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "css/account-menu.css?v=20261130-purple-account-actions-1";
    document.head.appendChild(stylesheet);
  }

  const authData = JSON.parse(localStorage.getItem("loanAuth") || '{"username":"Admin"}');

  const accountMenu = document.createElement("div");
  accountMenu.className = "sidebar-account";
  accountMenu.innerHTML = `
    <div class="account-user"><span class="account-avatar"><i class="fa-solid fa-circle-user" aria-hidden="true"></i><img class="account-avatar-image" alt="Profile photo" hidden></span><div>${authData.username}<span>Signed in</span></div></div>
    <div class="account-actions">
      <button class="account-action" type="button" title="Settings" aria-label="Settings" onclick="window.location.href='Settings.html'"><i class="fa-solid fa-gear"></i><span>Settings</span></button>
      <button class="account-action logout" type="button" title="Logout" aria-label="Logout" id="logout-button"><i class="fa-solid fa-right-from-bracket"></i><span>Logout</span></button>
    </div>`;
  sidebar.appendChild(accountMenu);
  applyProfilePhotoToSidebar_(localStorage.getItem("loanProfileImageUrl"));

  document.getElementById("logout-button").addEventListener("click", function () {
    localStorage.removeItem("loanLoggedIn");
    localStorage.removeItem("loanSessionToken");
    localStorage.removeItem("loanRole");
    localStorage.removeItem("loanPermissions");
    localStorage.removeItem("loanProfileImageUrl");
    try { sessionStorage.clear(); } catch (_) {}
    window.location.replace("Login.html");
  });
}

function addMobileMenuToggle() {
  const sidebar = document.querySelector(".sidebar");
  const brand = sidebar?.querySelector(".brand");
  if (!sidebar || !brand || brand.querySelector(".mobile-menu-toggle")) return;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "mobile-menu-toggle";
  toggle.setAttribute("aria-label", "Open navigation menu");
  toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML = '<i class="fa-solid fa-bars" aria-hidden="true"></i>';
  toggle.addEventListener("click", () => {
    const isOpen = sidebar.classList.toggle("mobile-menu-open");
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.setAttribute("aria-label", isOpen ? "Close navigation menu" : "Open navigation menu");
    toggle.innerHTML = `<i class="fa-solid fa-${isOpen ? "xmark" : "bars"}" aria-hidden="true"></i>`;
  });
  document.body.appendChild(toggle);
}

function loadCustomLoanTypes() {
  let customLoans = JSON.parse(localStorage.getItem('customLoans')) || [];
  const sidebarList = document.getElementById('sidebar-loan-list');
  const selectList = document.getElementById('loanTypeSelect');

  customLoans.forEach(loan => {
    if (sidebarList) {
      const existsInSidebar = Array.from(sidebarList.querySelectorAll('a')).some(a => a.textContent === loan);
      if (!existsInSidebar) {
        sidebarList.innerHTML += `<li><a href="CustomerDetails.html?loan=${encodeURIComponent(loan)}">${loan}</a></li>`;
      }
    }
    if (selectList) {
      const existsInSelect = Array.from(selectList.options).some(opt => opt.value === loan);
      if (!existsInSelect) {
        let option = document.createElement("option");
        option.value = loan;
        option.textContent = loan;
        selectList.appendChild(option);
      }
    }
  });
}

