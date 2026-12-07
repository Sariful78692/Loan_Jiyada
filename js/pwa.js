(function () {
  "use strict";

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let installPrompt = null;
  let serviceWorkerRegistration = null;
  let updateRequested = false;

  const bar = document.createElement("aside");
  bar.id = "app-pwa-bar";
  bar.setAttribute("aria-label", "App connection and installation controls");
  bar.innerHTML = '<span id="app-pwa-status" role="status" aria-live="polite"></span><button type="button" data-pwa-install hidden>Install app</button><button type="button" data-pwa-update hidden>Update app</button>';
  document.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("app-pwa-bar")) document.body.appendChild(bar);
    const installButton = bar.querySelector("[data-pwa-install]");
    const updateButton = bar.querySelector("[data-pwa-update]");
    const status = bar.querySelector("#app-pwa-status");

    function updateConnectionStatus() {
      const online = navigator.onLine;
      status.textContent = online ? "Online" : "Offline";
      status.classList.toggle("is-offline", !online);
      document.documentElement.classList.toggle("app-is-offline", !online);
      if (!online && !document.getElementById("app-offline-notice")) {
        const notice = document.createElement("div");
        notice.id = "app-offline-notice";
        notice.setAttribute("role", "status");
        notice.textContent = "Offline — reconnect to load current financial data. Collections and other changes need an internet connection.";
        document.body.appendChild(notice);
      } else if (online) document.getElementById("app-offline-notice")?.remove();
      let shield = document.getElementById("app-offline-shield");
      if (!online && !shield) {
        shield = document.createElement("div");
        shield.id = "app-offline-shield";
        shield.setAttribute("role", "alert");
        shield.textContent = "Current customer and financial information is unavailable offline. Reconnect to continue.";
        document.body.appendChild(shield);
      } else if (online) shield?.remove();
    }
    updateConnectionStatus();
    window.addEventListener("online", updateConnectionStatus);
    window.addEventListener("offline", updateConnectionStatus);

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
      updateButton.onclick = () => {
        updateRequested = true;
        registration.waiting?.postMessage({ type: "SKIP_WAITING" });
      };
    }

    if ("serviceWorker" in navigator && (location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname))) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(registration => {
        serviceWorkerRegistration = registration;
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
