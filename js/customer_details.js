let customersData = []; 
let allCollectionsData = []; 
let collectionsByCustomerId = new Map();
let currentLoanFilter = "";
let currentCustomerPage = 1;
let currentFilteredCustomerData = [];
let selectedCustomerId = null;
let selectedCustomerName = null;
let selectedLoanType = null;
let selectedAmount = null;
let lastCollectionReceipt = null;
let lastPaymentRecordId = "";
const closingCustomerIds = new Set();
const isGroupDetailsPage = window.location.pathname.toLowerCase().endsWith("groupdetails.html");
const isRdCollectPage = new URLSearchParams(window.location.search).get("mode") === "collect";

document.addEventListener("DOMContentLoaded", async function () {
  const urlParams = new URLSearchParams(window.location.search);
  currentLoanFilter = urlParams.get("loan") || (isGroupDetailsPage ? null : "RD Loan");

  const pageTitle = document.getElementById("page-title");
  if (isGroupDetailsPage && pageTitle) {
    pageTitle.innerHTML = '<i class="fa-solid fa-people-group"></i> Group Details';
  } else if (isRdCollectPage && pageTitle) {
    pageTitle.innerHTML = '<i class="fa-solid fa-hand-holding-dollar"></i> RD Collect';
  } else if (currentLoanFilter && pageTitle) {
    const displayLoanName = String(currentLoanFilter).trim().toLowerCase() === "rd loan" ? "RD" : currentLoanFilter;
    pageTitle.innerHTML = `<i class="fa-solid fa-users"></i> ${displayLoanName} Customers`;
  } else if (pageTitle) {
    pageTitle.innerHTML = `<i class="fa-solid fa-users"></i> All Customers`;
  }
  if (isRdCollectPage) {
    document.body.classList.add("rd-collect-page");
    document.querySelectorAll('.submenu a[href*="CustomerDetails.html"]').forEach(link => { link.style.color = ""; });
    document.querySelectorAll('.submenu a[href*="mode=collect"]').forEach(link => { link.style.color = "#fff"; });
  }

  // 🟢 সার্চ এবং ইয়ার ফিল্টারকে অটোমেটিক কানেক্ট করার লজিক
  const searchInputEl = document.getElementById("searchInput");
  if (searchInputEl) {
    searchInputEl.addEventListener("input", searchCustomers);
    searchInputEl.addEventListener("keyup", searchCustomers);
  }
  
  const yearFilterEl = document.getElementById("yearFilter");
  if (yearFilterEl) {
    yearFilterEl.addEventListener("change", searchCustomers);
  }

  await fetchCustomers();
});

async function fetchCustomers() {
  const tbody = document.getElementById("customer-table-body");
  const isRdLoanPage = String(currentLoanFilter || "").trim().toLowerCase() === "rd loan";
  const showRdPaymentSummaryColumns = isRdLoanPage && isRdCollectPage;
  if(tbody) {
    const columns = isRdLoanPage ? (showRdPaymentSummaryColumns ? 12 : 9) : 8;
    const skeletonRow = `<tr class="customer-loading-row">${Array.from({ length: columns }, (_, index) => `<td><span class="customer-skeleton ${index === 2 ? "customer-skeleton-name" : ""}"></span></td>`).join("")}</tr>`;
    tbody.innerHTML = `<tr><td colspan="${columns}" class="customer-loading-cell"><div class="customer-loading-card" role="status" aria-live="polite"><div class="customer-loading-heading"><span class="customer-loading-icon"><i class="fa-solid fa-users"></i></span><div><strong>Getting your customers ready</strong><span>Fetching the latest customer and loan details…</span></div><i class="fa-solid fa-circle-notch fa-spin customer-loading-spinner" aria-hidden="true"></i></div><div class="customer-skeleton-table" aria-hidden="true"><div class="customer-skeleton-header">${Array.from({ length: columns }, () => '<span class="customer-skeleton customer-skeleton-heading"></span>').join("")}</div>${skeletonRow}${skeletonRow}${skeletonRow}</div></div><span class="sr-only">Loading customer details</span></td></tr>`;
  }

  try {
    const view = isRdLoanPage ? "rd_customer_details" : isGroupDetailsPage ? "group_details" : "loan_customers";
    const data = await fetchAppData(view, false, currentLoanFilter || "Group Loan");
    applyCustomerDetailsData(data);

  } catch (err) {
    console.error("Failed to fetch", err);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="${isRdLoanPage ? (isRdCollectPage ? 12 : 9) : 8}" style="text-align:center;padding:32px;color:#c43b2d">Could not load customer data. Please refresh and try again.</td></tr>`;
    }
    const pageInfo = document.getElementById("customerPageInfo");
    if (pageInfo) pageInfo.textContent = "Customer data unavailable";
    ["customerPrevPage", "customerNextPage"].forEach(id => {
      const button = document.getElementById(id);
      if (button) button.disabled = true;
    });
  }
}

function applyCustomerDetailsData(data) {
  allCollectionsData = data.collections || [];
  collectionsByCustomerId = new Map();
  allCollectionsData.forEach(collection => {
    const id = String(collection["Customer ID"] || "").trim();
    if (!id) return;
    if (!collectionsByCustomerId.has(id)) collectionsByCustomerId.set(id, []);
    collectionsByCustomerId.get(id).push(collection);
  });

  const customerRecords = (isGroupDetailsPage ? (data.group_customers || []) : (data.customers || []))
    .filter(customer => String(customer["Status"] || "").trim().toLowerCase() !== "disabled");
  const activeCustomerIds = new Set(customerRecords
    .filter(customer => String(customer["Status"] || "").trim().toLowerCase() !== "closed")
    .map(customer => String(customer.ID || customer["Customer ID"] || "").trim())
    .filter(Boolean));
  customersData = customerRecords.filter(customer => {
    const status = String(customer["Status"] || "").trim().toLowerCase();
    const id = String(customer.ID || customer["Customer ID"] || "").trim();
    return (status !== "closed" || !id || !activeCustomerIds.has(id))
      && (!currentLoanFilter || String(customer["Loan Type"] || "").trim() === currentLoanFilter.trim());
  });
  renderTable(customersData);
}

function renderTable(data) {
  const tbody = document.getElementById("customer-table-body");
  if (!tbody) return;
  currentFilteredCustomerData = data;
  const pageSizeSelect = document.getElementById("customerPageSize");
  const pageSize = pageSizeSelect?.value === "all" ? Math.max(data.length, 1) : Number(pageSizeSelect?.value || 10);
  const pageCount = Math.max(1, Math.ceil(data.length / pageSize));
  currentCustomerPage = Math.min(Math.max(1, currentCustomerPage), pageCount);
  const firstIndex = (currentCustomerPage - 1) * pageSize;
  const pageData = data.slice(firstIndex, firstIndex + pageSize);
  const isRdLoanPage = String(currentLoanFilter || "").trim().toLowerCase() === "rd loan";
  const pageModule = isGroupDetailsPage || String(currentLoanFilter || "").toLowerCase().includes("group") ? "group" : "rd";
  const can = (action) => window.hasAppPermission ? window.hasAppPermission(pageModule, action) : true;
  const showRdPaymentSummaryColumns = isRdLoanPage && isRdCollectPage;
  const dateColumns = isRdLoanPage ? `
      <th style="padding: 8px 7px; font-weight: bold; white-space: nowrap;">Start Date</th>
      <th style="padding: 8px 7px; font-weight: bold; white-space: nowrap;">End Date</th>` : "";
  
  tbody.innerHTML = `
    <tr style="background-color: #f8fafc; text-align: left; color: #0284c7; font-size: 13px; text-transform: uppercase; border-bottom: 2px solid #e2e8f0;">
      <th style="padding: 8px 7px; font-weight: bold;">Photo</th>
      <th style="padding: 8px 7px; font-weight: bold;">ID</th>
      <th style="padding: 8px 7px; font-weight: bold;">Name</th>
      <th style="padding: 8px 7px; font-weight: bold;">Mobile No</th>
      <th style="padding: 8px 7px; font-weight: bold;">Address</th>
      <th style="padding: 8px 7px; font-weight: bold;">Loan Type</th>
      ${isRdLoanPage ? "" : '<th style="padding: 8px 7px; font-weight: bold;">Occupation</th>'}
      ${dateColumns}
      ${isRdLoanPage ? `
      <th style="padding: 8px 7px; font-weight: bold; white-space: nowrap;">RD Amount</th>
      ${showRdPaymentSummaryColumns ? `
      <th style="padding: 8px 7px; font-weight: bold; white-space: nowrap;">Total Amount</th>
      <th style="padding: 8px 7px; font-weight: bold; white-space: nowrap; color:#059669;">Received Amount</th>
      <th style="padding: 8px 7px; font-weight: bold; white-space: nowrap; color:#7c3aed;">Maturity Amount</th>` : ""}` : ""}
      <th style="padding: 8px 7px; font-weight: bold; text-align: center;">Actions</th>
    </tr>
  `;

  if (data.length === 0) {
    tbody.innerHTML += `
      <tr>
        <td colspan="${isRdLoanPage ? (showRdPaymentSummaryColumns ? 13 : 10) : 8}" style="text-align: center; padding: 40px; color: #ef4444; font-size: 18px; font-weight: bold; background: #fef2f2;">
          <i class="fa-solid fa-folder-open" style="font-size: 40px; margin-bottom: 15px; display: block; color: #f87171;"></i>
          No Data Available Here
        </td>
      </tr>
    `;
  }

  pageData.forEach((cust) => {
    const tr = document.createElement("tr");
    tr.style.borderBottom = "1px solid #e2e8f0";

    let imgHtml = '<div style="width:40px; height:40px; background:#e2e8f0; border-radius:50%; display:flex; align-items:center; justify-content:center;"><i class="fa-solid fa-user" style="color:#64748b;"></i></div>';
    if (cust["Photo URL"] && cust["Photo URL"].includes("id=")) {
      const fileIdMatch = cust["Photo URL"].match(/id=([a-zA-Z0-9_-]+)/);
      if (fileIdMatch && fileIdMatch[1]) {
        const newUrl = `https://drive.google.com/thumbnail?id=${fileIdMatch[1]}&sz=w150-h150`;
        imgHtml = `<img class="customer-photo-zoom" src="${newUrl}" onerror="this.src='https://cdn-icons-png.flaticon.com/512/149/149071.png';" alt="Profile" style="width:40px; height:40px; border-radius:50%; object-fit:cover; border: 1px solid #cbd5e1;">`;
      }
    }

    const custId = String(cust["ID"]).trim();
    
    let loanStatus = String(cust["Status"] || "").trim().toLowerCase();
    if (loanStatus !== "closed") {
      loanStatus = "active";
    }

    const customerCollections = collectionsByCustomerId.get(custId) || [];
    // RD collections are one installment per calendar day. Keep the displayed
    // received total consistent with Pay Days if duplicate rows exist for a day.
    const receivedRdAmount = sumUniqueDailyCollections(customerCollections);
    const payDays = new Set(customerCollections.map(col => normalizeCollectionDate(col["Collection Date"])).filter(Boolean)).size;
    const dailyAmount = getCustomerInstallmentAmount(cust, receivedRdAmount, payDays);
    let durationDays = getCustomerDurationDays(cust, dailyAmount);
    // Older RD rows may have collections but no saved duration; these accounts use the standard 365-day term.
    if (!durationDays && isRdLoanPage && payDays > 0) durationDays = 365;
    const storedTotalAmount = cust["Total Amount"] || cust["Total Loan Amount"] || cust["Total RD Amount"] || cust["Total Amount (RD)"] || 0;
    const totalRdAmount = Number(String(storedTotalAmount).replace(/[^0-9.-]/g, "")) || dailyAmount * durationDays;
    const interestPercent = Number(String(cust["Interest %"] || cust["Interest Rate (%)"] || cust["Interest Rate"] || 0).replace(/[^0-9.-]/g, "")) || 0;
    const maturityAmount = receivedRdAmount + (receivedRdAmount * interestPercent / 100);
    const dates = isRdLoanPage ? getCustomerDates(cust, durationDays, customerCollections) : null;

    let actionButtonsHtml = ""; 
    
    if (isGroupDetailsPage) {
      actionButtonsHtml = `
        ${can("edit") ? `<button onclick="editCustomer('${custId}', 'Group_Customers')" style="background:#eab308;color:#fff;padding:6px 10px;border:0;border-radius:4px;cursor:pointer;margin-right:5px" title="Edit group customer">
          <i class="fa-solid fa-pen-to-square"></i>
        </button>` : ""}
        ${can("delete") ? `<button onclick="deleteCustomer('${custId}', 'Group_Customers')" style="background:#ef4444;color:#fff;padding:6px 10px;border:0;border-radius:4px;cursor:pointer" title="Delete group customer">
          <i class="fa-solid fa-trash"></i>
        </button>` : ""}
      `;
    } else if (loanStatus === "closed") {
      actionButtonsHtml = isRdCollectPage ? `
        <span style="color:#64748b;font-weight:bold;font-size:12px;background:#f1f5f9;padding:6px 10px;border-radius:4px;display:inline-block;margin-right:4px"><i class="fa-solid fa-lock"></i> Closed</span>
        ${can("reopen") ? `<button onclick="reopenCustomerLoan('${custId}')" style="background:linear-gradient(110deg,#2563eb,#4f46e5);color:white;padding:6px 10px;border:0;border-radius:7px;cursor:pointer;font-weight:700;box-shadow:0 3px 8px rgba(37,99,235,.18)" title="Re-open this loan"><i class="fa-solid fa-arrow-rotate-left"></i> Re-open</button>` : ""}
      ` : `
        <span style="color: #64748b; font-weight: bold; font-size: 12px; background: #f1f5f9; padding: 6px 10px; border-radius: 4px; margin-right: 5px; display: inline-block;">
          <i class="fa-solid fa-lock"></i> Closed
        </span>
        ${can("reopen") ? `<button onclick="reopenCustomerLoan('${custId}')" style="background: #3b82f6; color: white; padding: 6px 10px; border: none; border-radius: 4px; cursor: pointer;" title="Re-activate Loan">
          <i class="fa-solid fa-unlock"></i> Re-open
        </button>` : ""}
      `;
    } else if (isRdLoanPage) {
      let collectBtn = "";
      if (!isRdCollectPage) {
        collectBtn = "";
      } else if (totalRdAmount > 0 && receivedRdAmount >= totalRdAmount - 0.005) {
        collectBtn = can("close") ? `
          ${can("close") ? `<button onclick="closeCustomerLoan('${custId}')" style="background: #dc2626; color: white; padding: 6px 10px; border: none; border-radius: 4px; cursor: pointer; margin-right: 5px;" title="Close RD">
            <i class="fa-solid fa-lock"></i> RD Close
          </button>` : ""}
        ` : "";
      } else {
        collectBtn = `
          ${can("collect") ? `<button onclick="openCollectionModal('${custId}')" style="background: #10b981; color: white; padding: 6px 10px; border: none; border-radius: 4px; cursor: pointer; margin-right: 5px;" title="Collect Payment">
            <i class="fa-solid fa-indian-rupee-sign"></i> Collect
          </button>` : ""}
          ${can("close") ? `<button onclick="closeCustomerLoan('${custId}', true)" style="background:#dc2626;color:white;padding:6px 10px;border:0;border-radius:4px;cursor:pointer" title="Manually close this loan before full payment">
            <i class="fa-solid fa-lock"></i> Manual Close
          </button>` : ""}
        `;
      }

      actionButtonsHtml = isRdCollectPage ? collectBtn : `
        ${can("edit") ? `<button onclick="editCustomer('${custId}')" style="background: #eab308; color: white; padding: 6px 10px; border: none; border-radius: 4px; cursor: pointer; margin-right: 5px;" title="Edit">
          <i class="fa-solid fa-pen-to-square"></i>
        </button>` : ""}
        ${can("delete") ? `<button onclick="deleteCustomer('${custId}')" style="background: #ef4444; color: white; padding: 6px 10px; border: none; border-radius: 4px; cursor: pointer; margin-right: 5px;" title="Delete">
          <i class="fa-solid fa-trash"></i>
        </button>` : ""}
      `;
    } else {
      actionButtonsHtml = `
        ${can("edit") ? `<button onclick="editCustomer('${custId}')" style="background: #eab308; color: white; padding: 6px 10px; border: none; border-radius: 4px; cursor: pointer; margin-right: 5px;" title="Edit">
          <i class="fa-solid fa-pen-to-square"></i>
        </button>` : ""}
        ${can("delete") ? `<button onclick="deleteCustomer('${custId}')" style="background: #ef4444; color: white; padding: 6px 10px; border: none; border-radius: 4px; cursor: pointer;" title="Delete">
          <i class="fa-solid fa-trash"></i>
        </button>` : ""}
      `;
    }

    tr.innerHTML = `
      <td style="padding: 7px;">${imgHtml}</td>
      <td style="padding: 7px; white-space: nowrap;">${custId || "N/A"}</td>
      <td style="padding: 7px; font-weight: 500; color: #0f172a;">${cust["Customer Name"] || "N/A"}</td>
      <td style="padding: 7px;">${cust["Mobile No"] || "N/A"}</td>
      <td style="padding: 7px;">${cust["Address"] || "N/A"}</td>
      <td style="padding: 7px; font-weight: bold; color: #0284c7;">${String(cust["Loan Type"] || "N/A").trim().toLowerCase() === "rd loan" ? "RD" : (cust["Loan Type"] || "N/A")}</td>
      ${isRdLoanPage ? "" : `<td style="padding: 7px;">${cust["Occupation"] || "N/A"}</td>`}
      ${isRdLoanPage ? `
      <td style="padding: 7px; white-space: nowrap;">${dates.startDate}</td>
      <td style="padding: 7px; white-space: nowrap;">${dates.endDate}</td>
      ${showRdPaymentSummaryColumns ? `
      <td style="padding: 7px; white-space: nowrap; font-weight:600;">${formatMoney(dailyAmount)}</td>
      <td style="padding: 7px; white-space: nowrap; font-weight:600;">${formatMoney(totalRdAmount)}</td>
      <td style="padding: 7px; white-space: nowrap; font-weight:600; color:#059669;">${formatMoney(receivedRdAmount)}</td>
      <td style="padding: 7px; white-space: nowrap; font-weight:700; color:#7c3aed;">${formatMoney(maturityAmount)}</td>` : `<td style="padding: 7px; white-space: nowrap; font-weight:600;">${formatMoney(dailyAmount)}</td>`}` : ""}
      <td style="padding: 7px; text-align: center; white-space: nowrap;">
        ${actionButtonsHtml}
      </td>
    `;
    tbody.appendChild(tr);
  });
  const pageInfo = document.getElementById("customerPageInfo");
  if (pageInfo) pageInfo.textContent = `Showing ${data.length ? firstIndex + 1 : 0}–${Math.min(firstIndex + pageData.length, data.length)} of ${data.length}`;
  const previous = document.getElementById("customerPrevPage");
  const next = document.getElementById("customerNextPage");
  if (previous) previous.disabled = pageSizeSelect?.value === "all" || currentCustomerPage <= 1;
  if (next) next.disabled = pageSizeSelect?.value === "all" || currentCustomerPage >= pageCount;
}

function changeCustomerPage(offset) {
  currentCustomerPage += offset;
  renderTable(currentFilteredCustomerData);
}

function changeCustomerPageSize() {
  currentCustomerPage = 1;
  renderTable(currentFilteredCustomerData);
}

// 🟢 ইয়ার ফিল্টার এবং সার্চ লজিক (আপডেট করা হয়েছে)
function searchCustomers() {
  const inputEl = document.getElementById("searchInput");
  const yearFilterEl = document.getElementById("yearFilter");
  
  const input = inputEl ? inputEl.value.toLowerCase().trim() : "";
  const yearFilter = yearFilterEl ? yearFilterEl.value : "All";
  currentCustomerPage = 1;

  const filteredData = customersData.filter(cust => {
    const name = String(cust["Customer Name"] || "").toLowerCase();
    const mobile = String(cust["Mobile No"] || "").toLowerCase();
    
    // Start Date অথবা Timestamp থেকে সাল মেলানো
    const startDate = String(cust["Start Date"] || cust["Timestamp"] || ""); 

    const matchSearch = name.includes(input) || mobile.includes(input);
    const matchYear = yearFilter === "All" || startDate.includes(yearFilter);

    return matchSearch && matchYear;
  });
  
  renderTable(filteredData);
}

function openCollectionModal(id) {
  const cust = customersData.find(c => c["ID"] === id);
  if (!cust) return;

  selectedCustomerId = cust["ID"];
  selectedCustomerName = cust["Customer Name"];
  selectedLoanType = cust["Loan Type"];
  selectedAmount = cust["Loan Amount"] ? cust["Loan Amount"] : "0.00";

  const today = new Date().toISOString().substring(0, 10);
  document.getElementById("manual-collection-date").value = today;

  document.getElementById("collect-cust-name").innerText = selectedCustomerName;
  document.getElementById("collect-cust-id").innerText = "ID: " + selectedCustomerId;
  document.getElementById("collect-amount").innerText = "₹ " + selectedAmount;
  
  document.getElementById("collection-modal").classList.remove("hidden");
}

function closeCollectionModal() {
  document.getElementById("collection-modal").classList.add("hidden");
}

async function submitCollection() {
  const collectionDate = document.getElementById("manual-collection-date").value;
  if (!collectionDate) {
    alert("Please select a collection date!");
    return;
  }

  const isDuplicate = allCollectionsData.some(col => {
    let existDate = col["Collection Date"] ? String(col["Collection Date"]).trim() : "";
    
    if (existDate.includes("T")) {
      existDate = existDate.split("T")[0];
    } else if (existDate.includes("-")) {
      const parts = existDate.split("-");
      if (parts[0].length !== 4) { 
        existDate = `${parts[2]}-${parts[1]}-${parts[0]}`; 
      }
    }

    return String(col["Customer ID"]).trim() === String(selectedCustomerId).trim() && existDate === collectionDate;
  });

  if (isDuplicate) {
    alert("⚠️ Warning: এই কাস্টমারের নামে এই তারিখে ইতিপূর্বেই একটি কালেকশন এন্ট্রি হয়ে গেছে! একই দিনে দ্বিতীয়বার কালেকশন নেওয়া যাবে না।");
    return;
  }

  const payBtn = document.getElementById("confirm-pay-btn");
  payBtn.disabled = true;
  payBtn.innerText = "Processing...";

  const payload = {
    action: "collectInstallment",
    customerId: selectedCustomerId,
    customerName: selectedCustomerName,
    loanType: selectedLoanType,
    collectionDate: collectionDate,
    amount: selectedAmount
  };

  try {
    const res = await postAppData(payload);
    const result = await res.json();

    if (result.status === "success") {
      alert("✅ Installment collected successfully for " + collectionDate + "!");
      closeCollectionModal();
      window.location.reload(); 
    } else if (result.message === "DUPLICATE_COLLECTION") {
      alert("⚠️ Warning: এই কাস্টমারের নামে এই তারিখে ইতিপূর্বেই একটি কালেকশন এন্ট্রি হয়ে গেছে!");
    } else {
      alert("❌ Failed to save collection.");
    }
  } catch (err) {
    alert("Network error. Please try again.");
    console.error(err);
  } finally {
    payBtn.disabled = false;
    payBtn.innerText = "Confirm Payment";
  }
}

async function deleteCustomer(id, sheetName = "") {
  if (!confirm("Are you sure you want to delete this customer?")) return;
  try {
    const res = await postAppData({ action: "delete", id: id, sheet: sheetName });
    const result = await res.json();
    if (result.status === "success") { alert("Customer deleted!"); location.reload(); }
    else alert("Error deleting: " + (result.message || "Customer not found."));
  } catch (err) { alert("Error deleting."); }
}

function editCustomer(id, sheetName = "") {
  const customerToEdit = customersData.find(c => c["ID"] === id); 
  if(customerToEdit) {
    sessionStorage.removeItem("reopenCustomerLoan");
    sessionStorage.removeItem("reopenReturnUrl");
    sessionStorage.setItem("editCustomerData", JSON.stringify(customerToEdit));
    if (sheetName) sessionStorage.setItem("editCustomerSheet", sheetName);
    else sessionStorage.removeItem("editCustomerSheet");
    sessionStorage.setItem("customerEditReturnUrl", window.location.href);
    window.location.href = "CustomerEdit.html";
  }
}

async function closeCustomerLoan(customerId, manualClose = false) {
  const customerKey = String(customerId || "").trim();
  if (!customerKey || closingCustomerIds.has(customerKey)) return;
  let confirmationMessage = "Are you sure you want to CLOSE this loan? \n\nThis will mark the customer as 'Closed' and move all their collections to the Archive sheet.";
  if (manualClose) {
    const customer = customersData.find(item => String(item["ID"] || "").trim() === customerKey);
    const collections = collectionsByCustomerId.get(customerKey) || [];
    const paidDays = new Set(collections.map(item => normalizeCollectionDate(item["Collection Date"])).filter(Boolean)).size;
    const paidAmount = sumUniqueDailyCollections(collections);
    const installmentAmount = getCustomerInstallmentAmount(customer || {}, paidAmount, paidDays);
    let durationDays = getCustomerDurationDays(customer || {}, installmentAmount);
    if (!durationDays && paidDays > 0) durationDays = 365;
    const storedTotal = Number(String(customer?.["Total Amount"] || customer?.["Total Loan Amount"] || customer?.["Total RD Amount"] || customer?.["Total Amount (RD)"] || "").replace(/[^0-9.-]/g, "")) || 0;
    const totalAmount = storedTotal || installmentAmount * durationDays;
    const unpaidAmount = Math.max(0, totalAmount - paidAmount);
    confirmationMessage = `Manually close this RD loan with ${formatMoney(unpaidAmount)} still unpaid?\n\nThe customer will be marked Closed and existing collections will be moved to the Archive sheet. Reopening the loan will be required to collect more payments.`;
  }
  if (!confirm(confirmationMessage)) {
    return;
  }

  closingCustomerIds.add(customerKey);
  try {
    const res = await postAppData({ action: "close_loan", customerId: customerKey });
    const result = await res.json();
    if (result.status === "success") {
      if (result.alreadyClosed) {
        alert("This RD loan was already closed. No duplicate records were saved.");
        window.location.reload();
        return;
      }
      const archivedCount = Number(result.archivedCollections || 0);
      alert(archivedCount > 0
        ? `Loan closed and ${archivedCount} collection record(s) archived successfully!`
        : "Loan closed. No collection records were found to move to the archive.");
      window.location.reload(); 
    } else {
      alert("Failed to close loan: " + (result.message || "Unknown error"));
    }
  } catch (err) {
    alert("Failed to connect to the server.");
  } finally {
    closingCustomerIds.delete(customerKey);
  }
}

async function reopenCustomerLoan(customerId) {
  const customerToReopen = customersData.find(customer => String(customer["ID"]).trim() === String(customerId).trim());
  if (!customerToReopen) {
    alert("Could not find this customer. Refresh the page and try again.");
    return;
  }
  if (!confirm("Open this customer in the edit page. Save the form to re-open the loan?")) return;

  sessionStorage.setItem("editCustomerData", JSON.stringify(customerToReopen));
  sessionStorage.removeItem("editCustomerSheet");
  sessionStorage.setItem("reopenCustomerLoan", "true");
  sessionStorage.setItem("reopenReturnUrl", window.location.href);
  window.location.href = "CustomerEdit.html";
}

function getCustomerInstallmentAmount(customer, receivedAmount = 0, paidDays = 0) {
  const storedAmount = customer["Loan Amount"] || customer["RD Amount"] || customer["Amount"] || customer["Daily Installment"] || customer["Installment Amount"] || 0;
  const parsedAmount = Number(String(storedAmount).replace(/[^0-9.-]/g, "")) || 0;
  return parsedAmount || (paidDays > 0 ? receivedAmount / paidDays : 0);
}

function sumUniqueDailyCollections(collections) {
  const seenDates = new Set();
  let total = 0;
  collections.forEach(collection => {
    const date = normalizeCollectionDate(collection["Collection Date"]);
    if (!date || seenDates.has(date)) return;
    seenDates.add(date);
    total += Number(String(collection["Amount"] || 0).replace(/[^0-9.-]/g, "")) || 0;
  });
  return total;
}

function getCustomerDurationDays(customer, installmentAmount = 0) {
  const rawDuration = customer["Duration (Days)"] || customer["Duration (Day)"] || customer["Duration Days"] || customer["Duration(Days)"] || customer["Loan Duration (Days)"] || customer["Loan Duration"] || customer["Term (Days)"] || customer["Duration"] || customer["Period (Days)"] || "";
  let days = parseInt(String(rawDuration).replace(/[^0-9-]/g, ""), 10) || 0;
  const start = parseStoredDate(customer["Start Date"] || customer["RD Start Date"] || customer["Start Date (RD)"] || customer["Loan Start Date"] || customer["Opening Date"]);
  const end = parseStoredDate(customer["End Date"] || customer["RD End Date"] || customer["Loan End Date"] || customer["Maturity Date"]);
  if (!days && start && end && end >= start) days = getCalendarDayDifference(start, end) + 1;
  if (!days && start) {
    const months = parseInt(String(customer["Duration (Month)"] || customer["Duration Months"] || "").replace(/[^0-9-]/g, ""), 10) || 0;
    if (months > 0) days = getCalendarDayDifference(start, addDays(addMonthsByCalendar(start, months), -1)) + 1;
  }
  if (!days && installmentAmount > 0) {
    const total = Number(String(customer["Total Amount"] || customer["Total Loan Amount"] || customer["Total RD Amount"] || customer["Total Amount (RD)"] || "").replace(/[^0-9.-]/g, "")) || 0;
    if (total > 0) days = Math.round(total / installmentAmount);
  }
  return Math.max(days, 0);
}

function getCustomerDates(customer, durationDays, collections = []) {
  const start = getCustomerStartDate(customer, collections);
  const startDate = start ? formatDisplayDate(start) : "—";
  // The start date is Day 1, so a 365-day RD ends 364 calendar days later.
  const storedEnd = parseStoredDate(customer["End Date"] || customer["RD End Date"] || customer["Loan End Date"] || customer["Maturity Date"]);
  const endDate = storedEnd
    ? formatDisplayDate(storedEnd)
    : (start && durationDays > 0 ? formatDisplayDate(addDays(start, durationDays - 1)) : "—");
  const dueDay = start && durationDays > 0 ? getRemainingDays(start, durationDays) : null;
  const dueDays = getCustomerDueDays(durationDays, collections);
  const dueDate = dueDays !== null ? `${dueDays} Days` : "—";

  return { startDate, endDate, dueDate, dueDay };
}

function getCustomerDueDays(durationDays, collections = []) {
  if (!durationDays) return null;
  const paidDays = new Set(collections
    .map(item => normalizeCollectionDate(item["Collection Date"]))
    .filter(Boolean)).size;
  return Math.max(0, durationDays - Math.min(durationDays, paidDays));
}

function getCustomerStartDate(customer, collections = []) {
  const storedStart = customer["Start Date"] || customer["RD Start Date"] || customer["Start Date (RD)"] || customer["Loan Start Date"] || customer["Opening Date"];
  const parsedStart = parseStoredDate(storedStart);
  if (parsedStart) return parsedStart;
  const collectionDates = collections.map(item => parseStoredDate(item["Collection Date"])).filter(Boolean).sort((a, b) => a - b);
  return collectionDates[0] || null;
}

function getRemainingDays(startDate, durationDays) {
  const today = new Date();
  // Count both the start date and today: start date is Day 1.
  const elapsedDays = getCalendarDayDifference(startDate, today) + 1;
  const completedDays = Math.min(durationDays, Math.max(0, elapsedDays));
  return durationDays - completedDays;
}

function getCalendarDayDifference(fromDate, toDate) {
  const fromUtc = Date.UTC(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const toUtc = Date.UTC(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
  return Math.round((toUtc - fromUtc) / 86400000);
}

function parseStoredDate(value) {
  if (!value) return null;
  const rawValue = String(value).trim();
  let normalized = normalizeCollectionDate(rawValue);
  const slashDate = rawValue.match(/^(\d{1,2})[\/](\d{1,2})[\/](\d{4})$/);
  if (slashDate) {
    const first = Number(slashDate[1]), second = Number(slashDate[2]);
    const day = first > 12 ? first : (second > 12 ? second : first);
    const month = first > 12 ? second : (second > 12 ? first : second);
    normalized = `${slashDate[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  let date = new Date(`${normalized}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    date = new Date(rawValue);
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function addMonthsByCalendar(date, months) {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + Number(months));
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

function formatDisplayDate(date) {
  return formatDateInput(date).split("-").reverse().join("-");
}

// RD collection: accept a date range, save one installment for each selected day,
// then keep the modal open so the saved payment can be printed as a receipt.
function handleCollectionDateChange(field) {
  const input = document.getElementById(`collection-${field}-date`);
  if (input.value && input.value > getIndiaTodayDateInput()) {
    input.value = "";
    alert("Future dates cannot be collected. Please choose today or an earlier date.");
  }
  const paidDates = new Set(allCollectionsData
    .filter(item => String(item["Customer ID"]).trim() === String(selectedCustomerId).trim())
    .map(item => normalizeCollectionDate(item["Collection Date"])));
  if (input.value && paidDates.has(input.value)) {
    input.value = "";
    alert("This date has already been paid. Please choose an unpaid date.");
  }
  const lastPayment = getLastCustomerPaymentDate();
  if (lastPayment && input.value && input.value <= lastPayment) {
    input.value = "";
    alert("Please choose a date after the last payment date.");
  }
  updateCollectionRangeSummary();
}

function getLastCustomerPaymentDate() {
  const dates = allCollectionsData
    .filter(item => String(item["Customer ID"]).trim() === String(selectedCustomerId).trim())
    .map(item => normalizeCollectionDate(item["Collection Date"]))
    .filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  return dates.at(-1) || "";
}

function getLastCustomerPaymentRecord() {
  const records = allCollectionsData
    .filter(item => String(item["Customer ID"] || "").trim() === String(selectedCustomerId).trim())
    .sort((a, b) => normalizeCollectionDate(a["Collection Date"]).localeCompare(normalizeCollectionDate(b["Collection Date"])));
  return records.at(-1) || null;
}

function updateLastPaymentDateDisplay() {
  const record = getLastCustomerPaymentRecord();
  lastPaymentRecordId = record ? String(record["Collection ID"] || "") : "";
  const dateValue = record ? normalizeCollectionDate(record["Collection Date"]) : "";
  document.getElementById("last-payment-date").textContent = dateValue
    ? new Date(`${dateValue}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "No payments yet";
  document.getElementById("delete-last-payment-date").hidden = !record || (window.hasAppPermission && !window.hasAppPermission("rd", "delete"));
}

function updateCollectionDateMinimum() {
  const lastDate = getLastCustomerPaymentDate();
  const minDate = lastDate ? new Date(`${lastDate}T00:00:00`) : null;
  if (minDate) minDate.setDate(minDate.getDate() + 1);
  ["collection-start-date", "collection-end-date"].forEach(id => {
    const input = document.getElementById(id);
    if (input) input.min = minDate ? formatDateInput(minDate) : "";
  });
}

async function deleteLastPayment() {
  const record = allCollectionsData.find(item => String(item["Collection ID"] || "") === lastPaymentRecordId);
  if (!record) return alert("Last payment record was not found. Refresh and try again.");
  const displayDate = normalizeCollectionDate(record["Collection Date"]).split("-").reverse().join("-");
  if (!confirm(`Remove the payment of ${formatMoney(record.Amount)} recorded on ${displayDate}?`)) return;
  try {
    const response = await postAppData({ action: "delete_collection", collectionId: lastPaymentRecordId, id: lastPaymentRecordId });
    const result = await response.json();
    if (!response.ok || result.status !== "success") throw new Error(result.message || "Could not remove the payment.");
    allCollectionsData = allCollectionsData.filter(item => String(item["Collection ID"] || "") !== lastPaymentRecordId);
    const customerId = String(selectedCustomerId).trim();
    collectionsByCustomerId.set(customerId, allCollectionsData.filter(item => String(item["Customer ID"] || "").trim() === customerId));
    updateLastPaymentDateDisplay();
    const customer = customersData.find(item => String(item["ID"] || "").trim() === customerId);
    if (customer) updateCollectionPaidDue(customer);
    updateCollectionDateMinimum();
    updateCollectionRangeSummary();
    alert("Last payment removed successfully.");
  } catch (error) {
    alert("Could not remove the payment: " + error.message);
  }
}

function updateCollectionPaidDue(cust) {
  const customerCollections = allCollectionsData.filter(item => String(item["Customer ID"]).trim() === String(cust["ID"]).trim());
  const paidAmount = sumUniqueDailyCollections(customerCollections);
  const paidDays = new Set(customerCollections.map(item => normalizeCollectionDate(item["Collection Date"])).filter(Boolean)).size;
  const installmentAmount = getCustomerInstallmentAmount(cust, paidAmount, paidDays);
  let durationDays = getCustomerDurationDays(cust, installmentAmount);
  if (!durationDays && paidDays > 0) durationDays = 365;
  const storedTotal = Number(String(cust["Total Amount"] || cust["Total Loan Amount"] || cust["Total RD Amount"] || cust["Total Amount (RD)"] || "").replace(/[^0-9.-]/g, "")) || 0;
  const totalAmount = storedTotal || installmentAmount * durationDays;
  document.getElementById("collection-paid-days").textContent = String(paidDays);
  document.getElementById("collection-due-days").textContent = String(getCustomerDueDays(durationDays, customerCollections) ?? 0);
  document.getElementById("collection-total-paid").textContent = formatMoney(paidAmount);
  document.getElementById("collection-due-amount").textContent = formatMoney(Math.max(0, totalAmount - paidAmount));
}

function openCollectionModal(id) {
  const cust = customersData.find(c => String(c["ID"]) === String(id));
  if (!cust) return;

  selectedCustomerId = cust["ID"];
  selectedCustomerName = cust["Customer Name"];
  selectedLoanType = cust["Loan Type"];
  selectedAmount = cust["Loan Amount"] || "0.00";

  const today = getIndiaTodayDateInput();
  document.getElementById("collection-start-date").value = today;
  document.getElementById("collection-end-date").value = today;
  document.getElementById("collection-start-date").max = today;
  document.getElementById("collection-end-date").max = today;
  const paidDates = allCollectionsData.filter(item => String(item["Customer ID"]).trim() === String(selectedCustomerId).trim()).map(item => normalizeCollectionDate(item["Collection Date"])).filter(Boolean).sort();
  updateCollectionPaidDue(cust);
  updateLastPaymentDateDisplay();
  const minDate = paidDates.at(-1) || "";
  const minSelectableDate = minDate ? new Date(`${minDate}T00:00:00`) : null;
  if (minSelectableDate) minSelectableDate.setDate(minSelectableDate.getDate() + 1);
  ["collection-start-date", "collection-end-date"].forEach(id => {
    const dateInput = document.getElementById(id);
    dateInput.min = minSelectableDate ? formatDateInput(minSelectableDate) : "";
  });
  if (minDate && today <= minDate) {
    const nextDate = new Date(`${minDate}T00:00:00`);
    nextDate.setDate(nextDate.getDate() + 1);
    const nextValue = formatDateInput(nextDate);
    document.getElementById("collection-start-date").value = nextValue;
    document.getElementById("collection-end-date").value = nextValue;
  }
  document.getElementById("collect-cust-name").innerText = selectedCustomerName;
  document.getElementById("collect-cust-id").innerText = "ID: " + selectedCustomerId;
  document.getElementById("print-receipt-btn").classList.add("hidden");
  document.getElementById("whatsapp-receipt-btn").classList.add("hidden");
  document.getElementById("confirm-pay-btn").classList.remove("hidden");
  document.getElementById("close-collection-btn").innerText = "Cancel";
  updateCollectionRangeSummary();
  document.getElementById("collection-modal").classList.remove("hidden");
}

function getDateRange(startDate, endDate) {
  const dates = [];
  const cursor = new Date(startDate + "T00:00:00");
  const end = new Date(endDate + "T00:00:00");
  while (cursor <= end) {
    dates.push(formatDateInput(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

function formatDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getIndiaTodayDateInput() {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatMoney(amount) {
  return "₹ " + Number(amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function syncCollectionDate() {
  document.getElementById("collection-end-date").value = document.getElementById("collection-start-date").value;
}

function normalizeCollectionDate(value) {
  const date = String(value || "").trim();
  if (date.includes("T")) return date.split("T")[0];
  const parts = date.split("-");
  return parts.length === 3 && parts[0].length !== 4 ? `${parts[2]}-${parts[1]}-${parts[0]}` : date;
}

function updateCollectionRangeSummary() {
  const startDate = document.getElementById("collection-start-date").value;
  const endDate = document.getElementById("collection-end-date").value;
  const daysEl = document.getElementById("collection-days");
  const amountEl = document.getElementById("collect-amount");
  if (!startDate || !endDate) {
    daysEl.innerText = "Select a payment date";
    amountEl.innerText = "";
  } else if (startDate > endDate) {
    daysEl.innerText = "End date must be on or after the start date";
    amountEl.innerText = "";
  } else {
    const customerCollections = allCollectionsData.filter(item => String(item["Customer ID"]).trim() === String(selectedCustomerId).trim());
    const paidDates = new Set(customerCollections.map(item => normalizeCollectionDate(item["Collection Date"])).filter(Boolean));
    const unpaidDates = getDateRange(startDate, endDate).filter(date => !paidDates.has(date));
    const days = unpaidDates.length;
    daysEl.innerText = `${days} unpaid day${days === 1 ? "" : "s"} · ${startDate} to ${endDate}`;
    amountEl.innerText = formatMoney(Number(selectedAmount) * days);
  }
}

async function submitCollection() {
  const startDate = document.getElementById("collection-start-date").value;
  const endDate = document.getElementById("collection-end-date").value;
  if (!startDate || !endDate || startDate > endDate) {
    alert("Please select a valid date range.");
    return;
  }
  const today = getIndiaTodayDateInput();
  if (startDate > today || endDate > today) {
    alert("Future dates cannot be collected. Please choose today or an earlier date.");
    return;
  }
  const lastPaymentDate = getLastCustomerPaymentDate();
  if (lastPaymentDate && (startDate <= lastPaymentDate || endDate <= lastPaymentDate)) {
    alert("Choose a date range after the last payment date.");
    return;
  }

  const requestedDates = getDateRange(startDate, endDate);
  const customerEntries = allCollectionsData.filter(col => String(col["Customer ID"]).trim() === String(selectedCustomerId).trim());
  const existingDates = new Set(customerEntries.map(col => normalizeCollectionDate(col["Collection Date"])).filter(Boolean));
  const datesToCollect = requestedDates.filter(date => !existingDates.has(date));
  if (!datesToCollect.length) {
    alert("All selected dates have already been collected.");
    return;
  }
  const customer = customersData.find(item => String(item["ID"] || "").trim() === String(selectedCustomerId).trim());
  const paidDays = new Set(customerEntries.map(item => normalizeCollectionDate(item["Collection Date"])).filter(Boolean)).size;
  const paidAmount = sumUniqueDailyCollections(customerEntries);
  const installmentAmount = getCustomerInstallmentAmount(customer || {}, paidAmount, paidDays);
  let durationDays = getCustomerDurationDays(customer || {}, installmentAmount);
  if (!durationDays && paidDays > 0) durationDays = 365;
  const storedTotal = Number(String(customer?.["Total Amount"] || customer?.["Total Loan Amount"] || customer?.["Total RD Amount"] || customer?.["Total Amount (RD)"] || "").replace(/[^0-9.-]/g, "")) || 0;
  const totalAmount = storedTotal || installmentAmount * durationDays;
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  if (totalAmount > 0 && remainingAmount <= 0.005) {
    alert("This customer's total amount has already been paid.");
    return;
  }
  const dailyPaymentAmount = Number(String(selectedAmount).replace(/[^0-9.-]/g, "")) || 0;
  if (!dailyPaymentAmount) {
    alert("This customer's installment amount is unavailable.");
    return;
  }
  let collectionAmount = dailyPaymentAmount;
  const requestedAmount = dailyPaymentAmount * datesToCollect.length;
  if (totalAmount > 0 && requestedAmount > remainingAmount + 0.005) {
    if (datesToCollect.length === 1 && remainingAmount > 0) {
      collectionAmount = remainingAmount;
    } else {
      alert(`Selected payments exceed the remaining amount of ${formatMoney(remainingAmount)}. Choose fewer days.`);
      return;
    }
  }

  const payBtn = document.getElementById("confirm-pay-btn");
  payBtn.disabled = true;
  payBtn.innerText = "Processing...";
  try {
    const res = await postAppData({
        action: "collectInstallments",
        customerId: selectedCustomerId,
        customerName: selectedCustomerName,
        loanType: selectedLoanType,
        amount: collectionAmount,
        dates: datesToCollect
      });
    const result = await res.json();
    if (result.status !== "success") {
      const message = /action not matched|unknown action/i.test(String(result.message || ""))
        ? "Bulk collection is not enabled on the Apps Script deployment yet. Update and redeploy AppsScript-BankDetails-Update.gs."
        : result.message || "Unable to save payments.";
      throw new Error(message);
    }
    const collectedDates = Array.isArray(result.collectedDates) ? result.collectedDates : [];
    collectedDates.forEach(collectionDate => {
      allCollectionsData.push({
        "Customer ID": selectedCustomerId,
        "Customer Name": selectedCustomerName,
        "Loan Type": selectedLoanType,
        "Collection Date": collectionDate,
        "Amount": collectionAmount
      });
    });
    const refreshedCustomerId = String(selectedCustomerId).trim();
    collectionsByCustomerId.set(refreshedCustomerId, allCollectionsData.filter(item => String(item["Customer ID"] || "").trim() === refreshedCustomerId));
    const selectedCustomer = customersData.find(customer => String(customer["ID"]).trim() === String(selectedCustomerId).trim());
    if (selectedCustomer) updateCollectionPaidDue(selectedCustomer);
    if (!collectedDates.length) throw new Error("The selected payments were already collected.");
    renderTable(currentFilteredCustomerData);

    lastCollectionReceipt = { customerId: selectedCustomerId, customerName: selectedCustomerName, mobileNo: customer?.["Mobile No"] || "", loanType: selectedLoanType, dates: collectedDates, dailyAmount: collectionAmount, totalAmount: collectionAmount * collectedDates.length, paidAt: new Date() };
    document.getElementById("print-receipt-btn").classList.remove("hidden");
    document.getElementById("whatsapp-receipt-btn").classList.toggle("hidden", !normalizeCollectionWhatsAppNumber(lastCollectionReceipt.mobileNo));
    payBtn.classList.add("hidden");
    document.getElementById("close-collection-btn").innerText = "Close";
    const skippedCount = Number(result.duplicateCount || 0);
    alert(`Payment confirmed for ${collectedDates.length} day(s)${skippedCount ? `; ${skippedCount} already-paid day(s) were skipped` : ""}. You can now print or share the receipt on WhatsApp.`);
  } catch (err) {
    alert("Payment could not be completed: " + err.message);
    console.error(err);
  } finally {
    payBtn.disabled = false;
    payBtn.innerText = "Confirm Payment";
  }
}

function normalizeCollectionWhatsAppNumber(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  else if (digits.length === 11 && digits.startsWith("0")) digits = `91${digits.slice(1)}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : "";
}

function shareCollectionReceiptOnWhatsApp() {
  if (!lastCollectionReceipt) return;
  const receipt = lastCollectionReceipt;
  const number = normalizeCollectionWhatsAppNumber(receipt.mobileNo);
  if (!number) return alert("This customer has no valid WhatsApp number saved.");
  const firstDate = receipt.dates[0];
  const lastDate = receipt.dates[receipt.dates.length - 1];
  const formatDate = value => String(value || "").split("-").reverse().join("-");
  const amount = Number(receipt.totalAmount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dayCount = receipt.dates.length;
  const message = `Dear ${receipt.customerName || "Customer"}, your ${receipt.loanType || "RD Loan"} installment payment has been received.\nPaid days: ${dayCount}\nPayment period: ${formatDate(firstDate)}${firstDate === lastDate ? "" : ` to ${formatDate(lastDate)}`}\nAmount received: ₹${amount}\nCustomer ID: ${receipt.customerId || ""}\nThank you.`;
  window.open(`https://wa.me/${number}?text=${encodeURIComponent(message)}`, "_blank", "noopener");
}

function printCollectionDetails() {
  const printWindow = window.open("", "_blank", "width=800,height=700");
  if (!printWindow) {
    alert("Please allow pop-ups to print payment details.");
    return;
  }
  const printDate = value => {
    const parts = String(value || "").split("-");
    return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : value || "—";
  };
  const customer = customersData.find(item => String(item["ID"] || "").trim() === String(selectedCustomerId).trim()) || {};
  const customerCollections = allCollectionsData.filter(item => String(item["Customer ID"] || "").trim() === String(selectedCustomerId).trim());
  const paidDays = new Set(customerCollections.map(item => normalizeCollectionDate(item["Collection Date"])).filter(Boolean)).size;
  const receivedAmount = sumUniqueDailyCollections(customerCollections);
  const installmentAmount = getCustomerInstallmentAmount(customer, receivedAmount, paidDays);
  let durationDays = getCustomerDurationDays(customer, installmentAmount);
  if (!durationDays && paidDays > 0) durationDays = 365;
  const customerDates = getCustomerDates(customer, durationDays, customerCollections);
  const storedTotal = Number(String(customer["Total Amount"] || customer["Total Loan Amount"] || customer["Total RD Amount"] || customer["Total Amount (RD)"] || "").replace(/[^0-9.-]/g, "")) || 0;
  const totalAmount = storedTotal || installmentAmount * durationDays;
  const interestPercent = Number(String(customer["Interest %"] || customer["Interest Rate (%)"] || customer["Interest Rate"] || 0).replace(/[^0-9.-]/g, "")) || 0;
  const maturityAmount = receivedAmount + receivedAmount * interestPercent / 100;
  const rows = [
    ["Customer Name", document.getElementById("collect-cust-name").textContent],
    ["Customer ID", document.getElementById("collect-cust-id").textContent],
    ["Paid Days", document.getElementById("collection-paid-days").textContent],
    ["Due Days", document.getElementById("collection-due-days").textContent],
    ["Total Amount", formatMoney(totalAmount)],
    ["Total Paid Amount", document.getElementById("collection-total-paid").textContent],
    ["Due Amount", document.getElementById("collection-due-amount").textContent],
    ["Maturity Amount", formatMoney(maturityAmount)],
    ["Start Date", customerDates.startDate],
    ["End Date", customerDates.endDate],
    ["Last Payment Date", document.getElementById("last-payment-date").textContent]
  ];
  const detailRows = rows.map(([label, value]) => `<tr><th>${escapeReceiptHtml(label)}</th><td>${escapeReceiptHtml(value)}</td></tr>`).join("");
  printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Payment Details</title><style>body{font-family:Arial,sans-serif;color:#172033;padding:32px;max-width:700px;margin:auto}h1{color:#124a72;font-size:24px;margin:0 0 6px}.sub{color:#64748b;margin:0 0 22px}table{width:100%;border-collapse:collapse}th,td{padding:11px 12px;border:1px solid #dbe3ed;text-align:left}th{width:38%;background:#f1f6fa;color:#334155}td{font-weight:600}@media print{body{padding:0}}</style></head><body><h1>RD Payment Details</h1><p class="sub">Loan Management</p><table>${detailRows}</table><script>window.onload=()=>window.print();</script></body></html>`);
  printWindow.document.close();
}

function escapeReceiptHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
}

function printCollectionReceipt() {
  if (!lastCollectionReceipt) return;
  const receipt = lastCollectionReceipt;
  const printWindow = window.open("", "_blank", "width=800,height=700");
  if (!printWindow) { alert("Please allow pop-ups to print the receipt."); return; }
  const dateList = receipt.dates.map(date => `<li>${escapeReceiptHtml(date)}</li>`).join("");
  const receiptLoanType = String(receipt.loanType).trim().toLowerCase() === "rd loan" ? "RD" : receipt.loanType;
  printWindow.document.write(`<!doctype html><html><head><title>Payment Receipt</title><style>body{font-family:Arial,sans-serif;color:#172033;padding:32px;max-width:650px;margin:auto}.head{border-bottom:3px solid #10b981;padding-bottom:16px;display:flex;justify-content:space-between}h1{margin:0;color:#047857;font-size:27px}.muted{color:#64748b}table{border-collapse:collapse;width:100%;margin:22px 0}td{padding:10px;border-bottom:1px solid #dbe3ed}.total{font-size:20px;font-weight:bold;color:#047857}ul{columns:2;padding-left:20px}@media print{body{padding:0}}</style></head><body><div class="head"><div><h1>Payment Receipt</h1><div class="muted">Loan Management</div></div><div class="muted">Issued: ${escapeReceiptHtml(receipt.paidAt.toLocaleString())}</div></div><table><tr><td>Customer Name</td><td><strong>${escapeReceiptHtml(receipt.customerName)}</strong></td></tr><tr><td>Customer ID</td><td>${escapeReceiptHtml(receipt.customerId)}</td></tr><tr><td>Loan Type</td><td>${escapeReceiptHtml(receipt.loanType)}</td></tr><tr><td>Daily Installment</td><td>${formatMoney(receipt.dailyAmount)}</td></tr><tr><td>Payment Dates (${receipt.dates.length})</td><td><ul>${dateList}</ul></td></tr><tr><td class="total">Total Paid</td><td class="total">${formatMoney(receipt.totalAmount)}</td></tr></table><p class="muted">This is a computer-generated payment receipt.</p><script>window.onload=()=>window.print();</script></body></html>`);
  printWindow.document.close();
}
