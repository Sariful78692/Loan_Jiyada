/* Loan Management PWA service worker.
   Financial/API data is never cached; only static app files and blank entry templates are stored. */
const STATIC_CACHE = "loan-manager-static-v44";
const APP_SHELL = [
  "/offline.html",
  "/CustomerEntry.html",
  "/GoldLoanEntry.html",
  "/GoldLoanSetting.html",
  "/GoldLoanReturn.html",
  "/GoldLoanReturnHistory.html",
  "/PersonalLoanEntry.html",
  "/IndusindAccountEntry.html",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
  "/icons/loan-manager-icon.svg",
  "/css/common.css",
  "/css/pwa.css",
  "/css/dashboard.css",
  "/css/customer.css",
  "/css/table.css",
  "/css/settings.css",
  "/css/personal-loan.css",
  "/css/personal-payment-pages.css",
  "/css/indusind-account.css",
  "/css/login.css",
  "/css/login-layout-fix.css",
  "/css/metal_rates.css",
  "/css/gold-camera.css",
  "/css/gold-loan-settings.css",
  "/css/account-menu.css",
  "/css/theme.css",
  "/js/pwa.js",
  "/js/common.js",
  "/js/login.js",
  "/js/dashboard.js",
  "/js/customer_details.js",
  "/js/customer_entry.js",
  "/js/customer_entry_camera.js",
  "/js/customer_name_sort.js",
  "/js/customer_edit.js",
  "/js/report.js",
  "/js/gold_loan.js",
  "/js/gold_loan_settings.js",
  "/js/goldLoanEntry.js",
  "/js/gold_loan_camera.js",
  "/js/gold_loan_details.js",
  "/js/gold_loan_return.js",
  "/js/gold_loan_return_history.js",
  "/js/gold_loan_emi.js",
  "/js/metal_rates.js",
  "/js/personal_loan.js",
  "/js/personal_loan_camera.js",
  "/js/personal_loan_details.js",
  "/js/personal_loan_payments.js",
  "/js/indusind_account.js",
  "/js/indusind_account_details.js",
  "/js/indusind_logo_settings.js",
  "/js/gold_print_logo_settings.js",
  "/js/rd_print_logo_settings.js",
  "/js/settings.js",
  "/js/profile_image_settings.js",
  "/js/user_management.js"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(STATIC_CACHE).then(cache =>
    Promise.all(APP_SHELL.map(async path => {
      try { await cache.add(new Request(path, { cache: "reload" })); }
      catch (error) { console.warn("PWA asset will be retried on next update:", path, error); }
    }))
  ));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith("loan-manager-") && key !== STATIC_CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET") return;

  // Never intercept third-party resources, API requests, or navigations into a cache.
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => {
      const entryPages = new Set(["/CustomerEntry.html", "/GoldLoanEntry.html", "/PersonalLoanEntry.html", "/IndusindAccountEntry.html"]);
      const offlineEntry = entryPages.has(url.pathname) ? await caches.match(url.pathname) : null;
      return offlineEntry || (await caches.match("/offline.html")) || new Response("You are offline.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }));
    return;
  }

  // Static same-origin resources use cache-first. No JSON, HTML, or dynamic API data is stored.
  if (/\.(?:css|js|svg|png|woff2?|ttf|ico)$/i.test(url.pathname)) {
    const cacheKey = new Request(url.origin + url.pathname, { method: "GET" });
    event.respondWith(caches.match(cacheKey).then(cached => cached || fetch(request).then(response => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        caches.open(STATIC_CACHE).then(cache => cache.put(cacheKey, copy));
      }
      return response;
    })));
  }
});
