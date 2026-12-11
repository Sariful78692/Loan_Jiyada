(function () {
  "use strict";

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let installPrompt = null;
  let serviceWorkerRegistration = null;
  let updateRequested = false;
  let pwaMenu = null;

  const bar = document.createElement("aside");
  bar.id = "app-pwa-bar";
  bar.setAttribute("aria-label", "App installation and update controls");
  bar.innerHTML = '<button type="button" data-pwa-queue hidden>Offline queue</button><button type="button" data-pwa-install hidden>Install app</button><button type="button" data-pwa-update hidden>Update app</button>';
  document.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("app-pwa-bar")) document.body.appendChild(bar);
    const installButton = bar.querySelector("[data-pwa-install]");
    const updateButton = bar.querySelector("[data-pwa-update]");
    const queueButton = bar.querySelector("[data-pwa-queue]");
    const offlineEntryPaths = new Set(["/CustomerEntry.html", "/GoldLoanEntry.html", "/PersonalLoanEntry.html", "/IndusindAccountEntry.html"]);
    const createRoute = offlineEntryPaths.has(window.location.pathname) && !new URLSearchParams(window.location.search).has("id");
    const canCreateOffline = createRoute && Boolean(localStorage.getItem("loanSessionToken"));

    function hasUnsavedFormChanges() {
      return Array.from(document.forms).some(form => form.dataset.pwaDirty === "true");
    }

    function applyWaitingUpdate(registration, manual = false) {
      if (!registration?.waiting || updateRequested) return;
      if (hasUnsavedFormChanges() || window.__loanWriteInProgress) {
        updateButton.hidden = false;
        if (manual && typeof showToast === "function") showToast("Save or finish the current form/payment before updating the app.", "warning");
        return;
      }
      updateRequested = true;
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
    }

    document.addEventListener("input", event => {
      const form = event.target.closest?.("form");
      if (form) form.dataset.pwaDirty = "true";
    }, true);
    document.addEventListener("change", event => {
      const form = event.target.closest?.("form");
      if (form) form.dataset.pwaDirty = "true";
    }, true);
    document.addEventListener("reset", event => {
      const form = event.target;
      setTimeout(() => {
        delete form.dataset.pwaDirty;
        if (serviceWorkerRegistration) applyWaitingUpdate(serviceWorkerRegistration);
      }, 0);
    }, true);
    window.addEventListener("app-write-complete", () => {
      if (serviceWorkerRegistration) applyWaitingUpdate(serviceWorkerRegistration);
    });

    const queuePanel = document.createElement("section");
    queuePanel.id = "app-pwa-queue-panel";
    queuePanel.hidden = true;
    queuePanel.setAttribute("aria-label", "Offline records awaiting sync");
    queuePanel.innerHTML = '<div class="pwa-queue-heading"><strong>Offline records</strong><button type="button" data-queue-close aria-label="Close offline queue">&times;</button></div><p class="pwa-queue-help">New records are encrypted on this device and sync after you reconnect. First deploy the Apps Script update and sign in again. Payments, edits, and deletes need internet.</p><div class="pwa-queue-list"></div><div class="pwa-queue-actions"><button type="button" data-queue-sync>Sync now</button></div>';
    document.body.appendChild(queuePanel);

    async function refreshQueuePanel() {
      if (typeof window.getOfflineQueueItems !== "function") return;
      try {
        const records = await window.getOfflineQueueItems();
        const count = records.length;
        queueButton.hidden = count === 0;
        queueButton.textContent = `Offline queue (${count})`;
        const list = queuePanel.querySelector(".pwa-queue-list");
        list.replaceChildren();
        const syncButton = queuePanel.querySelector("[data-queue-sync]");
        syncButton.disabled = !navigator.onLine || !count;
        if (!count) {
          const empty = document.createElement("p");
          empty.className = "pwa-queue-empty";
          empty.textContent = "No records waiting to sync.";
          list.appendChild(empty);
        }
        const labels = {
          create: "Customer record", create_group: "Group customer", create_gold_loan: "Gold loan record",
          save_personal_loan: "Personal loan record", create_indusind_account: "Account record"
        };
        records.sort((a, b) => a.createdAt - b.createdAt).forEach(record => {
          const row = document.createElement("article");
          row.className = "pwa-queue-record";
          const detail = document.createElement("div");
          const title = document.createElement("strong");
          title.textContent = labels[record.action] || "New record";
          const time = document.createElement("small");
          time.textContent = new Date(record.createdAt).toLocaleString();
          const state = document.createElement("span");
          state.className = `pwa-queue-state ${record.state}`;
          state.textContent = record.state === "needs-review" ? "Needs review" : record.state;
          detail.append(title, time, state);
          row.appendChild(detail);
          if (record.lastError) {
            const error = document.createElement("p");
            error.className = "pwa-queue-error";
            error.textContent = record.lastError;
            row.appendChild(error);
          }
          const actions = document.createElement("div");
          actions.className = "pwa-queue-record-actions";
          if (record.state === "failed") {
            const retry = document.createElement("button");
            retry.type = "button";
            retry.textContent = "Retry";
            retry.addEventListener("click", async () => {
              retry.disabled = true;
              await window.syncOfflineQueue({ retryFailed: true });
              refreshQueuePanel();
            });
            actions.appendChild(retry);
          }
          if (record.state !== "processing") {
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "secondary";
            remove.textContent = "Remove";
            remove.addEventListener("click", async () => {
              const warning = record.state === "needs-review"
                ? "The server may already have saved this record. Check the online records before removing it; submitting it again could create a duplicate. Remove the local copy anyway?"
                : "Remove this encrypted offline record from this device?";
              if (!window.confirm(warning)) return;
              await window.removeOfflineQueueItem(record.operationId);
              refreshQueuePanel();
            });
            actions.appendChild(remove);
          }
          row.appendChild(actions);
          list.appendChild(row);
        });
      } catch (error) {
        queueButton.hidden = true;
      }
    }
    queueButton.addEventListener("click", () => { queuePanel.hidden = false; refreshQueuePanel(); });
    queuePanel.querySelector("[data-queue-close]").addEventListener("click", () => { queuePanel.hidden = true; });
    queuePanel.querySelector("[data-queue-sync]").addEventListener("click", async event => {
      event.currentTarget.disabled = true;
      await window.syncOfflineQueue({ retryFailed: true });
      refreshQueuePanel();
    });
    window.addEventListener("app-offline-queue-changed", refreshQueuePanel);
    refreshQueuePanel();

    function setupStandaloneMenu() {
      if (!isStandalone() || pwaMenu) return;
      const sourceSidebar = document.querySelector(".sidebar");
      const sourceNav = sourceSidebar?.querySelector(".nav-menu");
      if (!sourceSidebar || !sourceNav) return;

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.id = "pwa-menu-toggle";
      toggle.setAttribute("aria-label", "Open navigation menu");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-controls", "pwa-side-menu");
      toggle.innerHTML = '<i class="fa-solid fa-bars" aria-hidden="true"></i>';

      const backdrop = document.createElement("div");
      backdrop.id = "pwa-menu-backdrop";
      backdrop.hidden = true;

      const drawer = document.createElement("aside");
      drawer.id = "pwa-side-menu";
      drawer.setAttribute("aria-label", "Main navigation");
      drawer.setAttribute("aria-hidden", "true");
      drawer.innerHTML = '<div class="pwa-drawer-header"><span>Loan Management</span><button type="button" class="pwa-drawer-close" aria-label="Close navigation menu"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><nav aria-label="App pages"></nav>';
      const nav = sourceNav.cloneNode(true);
      nav.removeAttribute("id");
      nav.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
      nav.classList.add("pwa-drawer-nav");
      drawer.querySelector("nav").appendChild(nav);

      const sourceAccount = sourceSidebar.querySelector(".sidebar-account");
      if (sourceAccount) {
        const account = sourceAccount.cloneNode(true);
        account.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
        const logout = account.querySelector(".logout");
        logout?.addEventListener("click", () => {
          localStorage.removeItem("loanLoggedIn");
          window.location.replace("Login.html");
        });
        drawer.appendChild(account);
      }

      function closeMenu(returnFocus = false) {
        drawer.classList.remove("is-open");
        backdrop.hidden = true;
        drawer.setAttribute("aria-hidden", "true");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "Open navigation menu");
        toggle.innerHTML = '<i class="fa-solid fa-bars" aria-hidden="true"></i>';
        document.body.classList.remove("pwa-menu-open");
        if (returnFocus) toggle.focus();
      }

      function openMenu() {
        drawer.classList.add("is-open");
        backdrop.hidden = false;
        drawer.setAttribute("aria-hidden", "false");
        toggle.setAttribute("aria-expanded", "true");
        toggle.setAttribute("aria-label", "Close navigation menu");
        toggle.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
        document.body.classList.add("pwa-menu-open");
        drawer.querySelector(".pwa-drawer-close").focus();
      }

      toggle.addEventListener("click", () => drawer.classList.contains("is-open") ? closeMenu() : openMenu());
      drawer.querySelector(".pwa-drawer-close").addEventListener("click", () => closeMenu(true));
      backdrop.addEventListener("click", () => closeMenu(true));
      drawer.querySelectorAll(".submenu-toggle").forEach(link => link.addEventListener("click", event => {
        event.preventDefault();
        const item = link.closest(".nav-item");
        const willOpen = !item.classList.contains("open");
        nav.querySelectorAll(".nav-item.has-submenu.open").forEach(openItem => openItem.classList.remove("open"));
        item.classList.toggle("open", willOpen);
        link.setAttribute("aria-expanded", String(willOpen));
      }));
      drawer.querySelectorAll("a").forEach(link => {
        if (!link.classList.contains("submenu-toggle")) link.addEventListener("click", () => closeMenu());
      });
      document.addEventListener("keydown", event => {
        if (event.key === "Escape" && drawer.classList.contains("is-open")) closeMenu(true);
      });

      document.body.append(toggle, backdrop, drawer);
      sourceSidebar.hidden = true;
      pwaMenu = drawer;
    }

    setupStandaloneMenu();
    if (canCreateOffline) window.startOfflineFormDraft?.(document.querySelector("form"));

    function updateConnectionStatus() {
      const online = navigator.onLine;
      document.querySelectorAll(".sidebar-account").forEach(account => {
        let status = account.querySelector(".sidebar-connection-status");
        if (!status) {
          status = document.createElement("div");
          status.className = "sidebar-connection-status";
          status.setAttribute("role", "status");
          status.setAttribute("aria-live", "polite");
          account.insertBefore(status, account.firstChild);
        }
        status.textContent = online ? "Online" : "Offline";
        status.classList.toggle("is-offline", !online);
      });
      document.documentElement.classList.toggle("app-is-offline", !online);
      if (!online && !document.getElementById("app-offline-notice")) {
        const notice = document.createElement("div");
        notice.id = "app-offline-notice";
        notice.setAttribute("role", "status");
        notice.textContent = canCreateOffline
          ? "Offline — new records will be encrypted and queued on this device. Payments, edits, and deletes need internet."
          : "Offline — reconnect to load current financial data and sync saved records.";
        document.body.appendChild(notice);
      } else if (online) document.getElementById("app-offline-notice")?.remove();
      let shield = document.getElementById("app-offline-shield");
      if (!online && !canCreateOffline && !shield) {
        shield = document.createElement("div");
        shield.id = "app-offline-shield";
        shield.setAttribute("role", "alert");
        shield.textContent = offlineEntryPaths.has(window.location.pathname) && !localStorage.getItem("loanSessionToken")
          ? "Offline drafts need the Apps Script update and a fresh online sign-in. Connect to finish setup."
          : "Current customer and financial information is unavailable offline. Reconnect to continue.";
        document.body.appendChild(shield);
      } else if (online) shield?.remove();
    }
    updateConnectionStatus();
    window.addEventListener("online", updateConnectionStatus);
    window.addEventListener("offline", updateConnectionStatus);
    window.addEventListener("online", () => window.syncOfflineQueue?.({ retryFailed: true }));
    if (navigator.onLine) setTimeout(() => window.syncOfflineQueue?.({ retryFailed: true }), 0);

    function updateInstallVisibility() {
      installButton.hidden = isStandalone() || (!installPrompt && !isIOS);
    }
    updateInstallVisibility();

    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      installPrompt = event;
      updateInstallVisibility();
    });
    window.addEventListener("appinstalled", () => {
      installPrompt = null;
      installButton.hidden = true;
    });

    installButton.addEventListener("click", async () => {
      if (isIOS) {
        let help = document.getElementById("app-pwa-ios-help");
        if (!help) {
          help = document.createElement("div");
          help.id = "app-pwa-ios-help";
          help.innerHTML = '<section class="pwa-help-card" role="dialog" aria-modal="true" aria-labelledby="pwa-ios-title"><h2 id="pwa-ios-title">Add Loan Manager to your Home Screen</h2><p>In Safari, tap the <strong>Share</strong> button, choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</p><button type="button">Done</button></section>';
          help.addEventListener("click", event => { if (event.target === help || event.target.closest("button")) help.hidden = true; });
          document.body.appendChild(help);
        }
        help.hidden = false;
        return;
      }
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      updateInstallVisibility();
    });

    function showUpdate(registration) {
      if (!registration.waiting || !navigator.serviceWorker.controller) return;
      updateButton.hidden = false;
      applyWaitingUpdate(registration);
      updateButton.onclick = () => applyWaitingUpdate(registration, true);
    }

    if ("serviceWorker" in navigator && (location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname))) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then(registration => {
        serviceWorkerRegistration = registration;
        registration.update().catch(error => console.warn("PWA update check failed:", error));
        showUpdate(registration);
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) showUpdate(registration);
          });
        });
      }).catch(error => console.error("Service worker registration failed:", error));
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (serviceWorkerRegistration && updateRequested && !window.__loanPwaReloading) {
          updateButton.hidden = true;
          window.__loanPwaReloading = true;
          window.location.reload();
        }
      });
    }
  });

  // Do not queue financial writes or present cached data as current while offline.
  const originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init = {}) {
    const method = String(init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!navigator.onLine && method !== "GET" && method !== "HEAD") {
      return Promise.reject(new TypeError("You are offline. Reconnect before saving or collecting payments."));
    }
    return originalFetch(input, init);
  };
})();
