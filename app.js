(function () {
  "use strict";

  const CFG = window.ANWAR_ORGANIC_CONFIG || {};
  const PRODUCTS = CFG.PRODUCTS || {
    milk: { name: "Milk", unit: "Liter(s)", minOrder: 0.5, step: 0.5, unitPricePerStep: 50 },
    yogurt: { name: "Yogurt", unit: "Kg", minOrder: 1, step: 1, unitPricePerStep: 300 },
    matha: { name: "Matha", unit: "Liter(s)", minOrder: 0.5, step: 0.5, unitPricePerStep: 100 }
  };

  const STORAGE_KEYS = {
    PROFILE: "anwar_organic_hq_profile_v1",
    PENDING_QUEUE: "anwar_organic_pending_orders_v1",
    LOCAL_SEQ: "anwar_organic_local_seq_v1"
  };

  // App state
  const state = {
    quantities: { milk: 0, yogurt: 0, matha: 0 },
    deferredInstallPrompt: null,
    isSubmitting: false
  };

  // DOM References
  const el = {
    form: document.getElementById("orderForm"),
    timestampDisplay: document.getElementById("orderTimestampDisplay"),
    timestampInput: document.getElementById("orderTimestampInput"),
    customerName: document.getElementById("customerName"),
    phoneNumber: document.getElementById("phoneNumber"),
    designation: document.getElementById("designation"),
    department: document.getElementById("department"),
    floorNo: document.getElementById("floorNo"),
    clearProfileBtn: document.getElementById("clearProfileBtn"),

    qtyInputs: {
      milk: document.getElementById("qty-milk"),
      yogurt: document.getElementById("qty-yogurt"),
      matha: document.getElementById("qty-matha")
    },
    itemRows: {
      milk: document.getElementById("row-milk"),
      yogurt: document.getElementById("row-yogurt"),
      matha: document.getElementById("row-matha")
    },
    subtotals: {
      milk: document.getElementById("sub-milk"),
      yogurt: document.getElementById("sub-yogurt"),
      matha: document.getElementById("sub-matha")
    },
    itemErrors: {
      milk: document.getElementById("err-milk"),
      yogurt: document.getElementById("err-yogurt"),
      matha: document.getElementById("err-matha")
    },
    generalItemsErr: document.getElementById("err-items"),
    totalBillDisplay: document.getElementById("totalBillDisplay"),

    paymentMethod: document.getElementById("paymentMethod"),
    bkashPanel: document.getElementById("bkashPanel"),
    bkashAmountDisplay: document.getElementById("bkashAmountDisplay"),
    transactionId: document.getElementById("transactionId"),

    sumName: document.getElementById("sumName"),
    sumFloor: document.getElementById("sumFloor"),
    sumMilk: document.getElementById("sumMilk"),
    sumYogurt: document.getElementById("sumYogurt"),
    sumMatha: document.getElementById("sumMatha"),
    sumRowMilk: document.getElementById("sumRowMilk"),
    sumRowYogurt: document.getElementById("sumRowYogurt"),
    sumRowMatha: document.getElementById("sumRowMatha"),
    sumTotal: document.getElementById("sumTotal"),
    sumPayment: document.getElementById("sumPayment"),
    sumTrxRow: document.getElementById("sumTrxRow"),
    sumTrxId: document.getElementById("sumTrxId"),

    submitErrorBanner: document.getElementById("submitErrorBanner"),
    orderNowBtn: document.getElementById("orderNowBtn"),
    orderNowText: document.getElementById("orderNowText"),
    orderNowArrow: document.getElementById("orderNowArrow"),
    orderNowSpinner: document.getElementById("orderNowSpinner"),

    confirmationModal: document.getElementById("confirmationModal"),
    confirmOrderIdValue: document.getElementById("confirmOrderIdValue"),
    copyOrderIdBtn: document.getElementById("copyOrderIdBtn"),
    confirmReceipt: document.getElementById("confirmReceipt"),
    confirmSyncNote: document.getElementById("confirmSyncNote"),
    newOrderBtn: document.getElementById("newOrderBtn"),

    installAppBtn: document.getElementById("installAppBtn"),
    installAppLabel: document.getElementById("installAppLabel"),
    installModal: document.getElementById("installModal"),
    installStepsList: document.getElementById("installStepsList"),
    closeInstallModalBtn: document.getElementById("closeInstallModalBtn"),

    syncBanner: document.getElementById("syncBanner"),
    syncBannerMsg: document.getElementById("syncBannerMsg"),
    retrySyncBtn: document.getElementById("retrySyncBtn")
  };

  /* ========================================================================
     Formatting Helpers
     ======================================================================== */

  /**
   * Formats Date into exact DD/MM/YYYY HH:MMam/pm format (e.g. 30/12/2026 02:15pm)
   */
  function formatOrderTimestamp(date) {
    const d = date instanceof Date ? date : new Date();
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();

    let hours = d.getHours();
    const ampm = hours >= 12 ? "pm" : "am";
    hours = hours % 12;
    if (hours === 0) hours = 12;
    const hh = String(hours).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");

    return `${dd}/${mm}/${yyyy} ${hh}:${min}${ampm}`;
  }

  function formatTk(amount) {
    return `${Number(amount || 0).toLocaleString("en-US")} Tk`;
  }

  function formatQty(value) {
    if (!Number.isFinite(value) || value === 0) return "0";
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(1)));
  }

  function computeItemAmount(key, qty) {
    const p = PRODUCTS[key];
    if (!p || qty <= 0) return 0;
    const steps = Math.round(qty / p.step);
    return steps * p.unitPricePerStep;
  }

  function computeTotalBill() {
    return (
      computeItemAmount("milk", state.quantities.milk) +
      computeItemAmount("yogurt", state.quantities.yogurt) +
      computeItemAmount("matha", state.quantities.matha)
    );
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* ========================================================================
     Live Timestamp
     ======================================================================== */

  function updateLiveTimestamp() {
    const formatted = formatOrderTimestamp(new Date());
    el.timestampDisplay.textContent = formatted;
    el.timestampInput.value = formatted;
  }

  /* ========================================================================
     Quantity Validation & Stepper Controls
     ======================================================================== */

  function validateProductInput(key, rawValue) {
    const p = PRODUCTS[key];
    const trimmed = String(rawValue).trim();

    if (trimmed === "" || trimmed === "0" || trimmed === "0.0") {
      return { valid: true, value: 0, message: "" };
    }

    if (!/^\d+(\.\d+)?$/.test(trimmed)) {
      return {
        valid: false,
        value: null,
        message:
          p.step === 1
            ? `${p.name} must be a whole number in ${p.unit} (e.g. 1, 2, 3)`
            : `${p.name} must be 0.5 ${p.unit} or a multiple of 0.5 (e.g. 0.5, 1, 1.5)`
      };
    }

    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) {
      return {
        valid: false,
        value: null,
        message: `Enter a valid non-negative quantity for ${p.name}`
      };
    }

    if (num === 0) {
      return { valid: true, value: 0, message: "" };
    }

    if (num < p.minOrder) {
      return {
        valid: false,
        value: null,
        message: `Minimum order for ${p.name} is ${p.minOrder} ${p.unit}`
      };
    }

    // Use integer scaling to avoid IEEE-754 float precision issues
    const scale = Math.round(1 / p.step);
    const scaled = num * scale;
    if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
      return {
        valid: false,
        value: null,
        message:
          p.step === 1
            ? `${p.name} increases in whole numbers (1, 2, 3...)`
            : `${p.name} must be a multiple of 0.5 (0.5, 1, 1.5, 2...)`
      };
    }

    const cleanVal = Math.round(scaled) / scale;
    return { valid: true, value: cleanVal, message: "" };
  }

  function setItemError(key, message) {
    el.itemErrors[key].textContent = message || "";
    el.itemRows[key].classList.toggle("has-error", Boolean(message));
  }

  function syncProductRowUI(key) {
    const qty = state.quantities[key];
    const row = el.itemRows[key];
    const downBtn = row.querySelector('[data-action="dec"]');
    const amount = computeItemAmount(key, qty);

    el.subtotals[key].textContent = formatTk(amount);
    row.classList.toggle("is-active", qty > 0 && !row.classList.contains("has-error"));
    if (downBtn) {
      downBtn.disabled = qty <= 0;
    }
  }

  function stepProduct(key, direction) {
    const p = PRODUCTS[key];
    const current = state.quantities[key];
    const scale = Math.round(1 / p.step);
    let nextUnits = Math.round(current * scale) + direction;

    if (nextUnits < 0) nextUnits = 0;
    const nextVal = nextUnits / scale;

    state.quantities[key] = nextVal;
    el.qtyInputs[key].value = formatQty(nextVal);
    setItemError(key, "");
    el.generalItemsErr.textContent = "";

    syncProductRowUI(key);
    updateSummaryAndTotals();
  }

  function handleManualQtyInput(key, commitFormat) {
    const input = el.qtyInputs[key];
    const check = validateProductInput(key, input.value);

    if (check.valid) {
      state.quantities[key] = check.value;
      setItemError(key, "");
      if (commitFormat) {
        input.value = formatQty(check.value);
      }
      if (check.value > 0) {
        el.generalItemsErr.textContent = "";
      }
    } else {
      setItemError(key, check.message);
    }

    syncProductRowUI(key);
    updateSummaryAndTotals();
  }

  /* ========================================================================
     Live Summary & Payment UI
     ======================================================================== */

  function updateSummaryAndTotals() {
    const total = computeTotalBill();
    const formattedTotal = formatTk(total);

    el.totalBillDisplay.textContent = formattedTotal;
    el.totalBillDisplay.classList.toggle("has-value", total > 0);
    el.sumTotal.textContent = formattedTotal;
    el.bkashAmountDisplay.textContent = formattedTotal;

    // Customer details
    const nameVal = el.customerName.value.trim();
    const floorVal = el.floorNo.value.trim();

    el.sumName.textContent = nameVal || "Not entered";
    el.sumName.classList.toggle("summary-kv__val--empty", !nameVal);

    el.sumFloor.textContent = floorVal || "Not entered";
    el.sumFloor.classList.toggle("summary-kv__val--empty", !floorVal);

    // Item quantities
    el.sumMilk.textContent = formatQty(state.quantities.milk);
    el.sumYogurt.textContent = formatQty(state.quantities.yogurt);
    el.sumMatha.textContent = formatQty(state.quantities.matha);

    el.sumRowMilk.classList.toggle("is-ordered", state.quantities.milk > 0);
    el.sumRowYogurt.classList.toggle("is-ordered", state.quantities.yogurt > 0);
    el.sumRowMatha.classList.toggle("is-ordered", state.quantities.matha > 0);

    // Payment method
    const method = el.paymentMethod.value;
    el.sumPayment.textContent = method || "Not selected";
    el.sumPayment.classList.toggle("summary-kv__val--empty", !method);

    const isBkash = method === "bKash";
    el.sumTrxRow.hidden = !isBkash;
    if (isBkash) {
      const trx = el.transactionId.value.trim();
      el.sumTrxId.textContent = trx || "Pending";
      el.sumTrxId.classList.toggle("summary-kv__val--empty", !trx);
    }
  }

  function handlePaymentMethodChange() {
    const isBkash = el.paymentMethod.value === "bKash";
    el.bkashPanel.hidden = !isBkash;
    el.transactionId.required = isBkash;
    el.transactionId.setAttribute("aria-required", String(isBkash));

    setFieldError(el.paymentMethod, "err-paymentMethod", "");
    if (!isBkash) {
      setFieldError(el.transactionId, "err-transactionId", "");
    }
    updateSummaryAndTotals();
  }

  /* ========================================================================
     Field Validation
     ======================================================================== */

  function setFieldError(inputEl, errorId, message) {
    const errEl = document.getElementById(errorId);
    if (errEl) errEl.textContent = message || "";
    if (inputEl) inputEl.classList.toggle("is-invalid", Boolean(message));
  }

  function validateForm() {
    let firstInvalidEl = null;
    let isValid = true;

    const requiredTextFields = [
      { input: el.customerName, errId: "err-customerName", label: "Name" },
      { input: el.phoneNumber, errId: "err-phoneNumber", label: "Phone Number" },
      { input: el.designation, errId: "err-designation", label: "Designation" },
      { input: el.department, errId: "err-department", label: "Department" },
      { input: el.floorNo, errId: "err-floorNo", label: "Floor No." }
    ];

    for (const item of requiredTextFields) {
      const val = item.input.value.trim();
      if (!val) {
        setFieldError(item.input, item.errId, `Please enter your ${item.label}`);
        isValid = false;
        if (!firstInvalidEl) firstInvalidEl = item.input;
      } else {
        setFieldError(item.input, item.errId, "");
      }
    }

    // Phone format check (must have at least 7 digits; accepts +8801... or 01...)
    const phoneDigits = el.phoneNumber.value.replace(/\D/g, "");
    if (el.phoneNumber.value.trim() && phoneDigits.length < 10) {
      setFieldError(el.phoneNumber, "err-phoneNumber", "Enter a valid phone number (e.g. 017XXXXXXXX)");
      isValid = false;
      if (!firstInvalidEl) firstInvalidEl = el.phoneNumber;
    }

    // Validate all product inputs
    let hasOrderedItem = false;
    for (const key of ["milk", "yogurt", "matha"]) {
      const check = validateProductInput(key, el.qtyInputs[key].value);
      if (!check.valid) {
        setItemError(key, check.message);
        isValid = false;
        if (!firstInvalidEl) firstInvalidEl = el.qtyInputs[key];
      } else {
        state.quantities[key] = check.value;
        el.qtyInputs[key].value = formatQty(check.value);
        setItemError(key, "");
        syncProductRowUI(key);
        if (check.value > 0) hasOrderedItem = true;
      }
    }

    if (!hasOrderedItem) {
      el.generalItemsErr.textContent = "Please select at least one item (Milk, Yogurt, or Matha) to place an order";
      isValid = false;
      if (!firstInvalidEl) firstInvalidEl = el.qtyInputs.milk;
    } else {
      el.generalItemsErr.textContent = "";
    }

    // Payment method
    const method = el.paymentMethod.value;
    if (!method) {
      setFieldError(el.paymentMethod, "err-paymentMethod", "Please select a payment method");
      isValid = false;
      if (!firstInvalidEl) firstInvalidEl = el.paymentMethod;
    } else {
      setFieldError(el.paymentMethod, "err-paymentMethod", "");
    }

    // bKash Transaction ID
    if (method === "bKash") {
      const trx = el.transactionId.value.trim();
      if (!trx) {
        setFieldError(el.transactionId, "err-transactionId", "Transaction ID is required for bKash payments");
        isValid = false;
        if (!firstInvalidEl) firstInvalidEl = el.transactionId;
      } else if (trx.length < 5) {
        setFieldError(el.transactionId, "err-transactionId", "Enter the complete bKash Transaction ID");
        isValid = false;
        if (!firstInvalidEl) firstInvalidEl = el.transactionId;
      } else {
        setFieldError(el.transactionId, "err-transactionId", "");
      }
    }

    updateSummaryAndTotals();

    if (firstInvalidEl) {
      firstInvalidEl.focus({ preventScroll: false });
      firstInvalidEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    return isValid;
  }

  /* ========================================================================
     Profile Persistence (Convenience for Daily HQ Repeat Buyers)
     ======================================================================== */

  function saveEmployeeProfile() {
    try {
      const profile = {
        name: el.customerName.value.trim(),
        phone: el.phoneNumber.value.trim(),
        designation: el.designation.value.trim(),
        department: el.department.value.trim(),
        floor: el.floorNo.value.trim()
      };
      localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(profile));
      el.clearProfileBtn.hidden = false;
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function loadEmployeeProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PROFILE);
      if (!raw) return;
      const profile = JSON.parse(raw);
      if (!profile || typeof profile !== "object") return;

      if (profile.name) el.customerName.value = profile.name;
      if (profile.phone) el.phoneNumber.value = profile.phone;
      if (profile.designation) el.designation.value = profile.designation;
      if (profile.department) el.department.value = profile.department;
      if (profile.floor) el.floorNo.value = profile.floor;

      if (profile.name || profile.phone) {
        el.clearProfileBtn.hidden = false;
      }
    } catch (_) {
      // Ignore malformed storage
    }
  }

  function clearEmployeeProfile() {
    try {
      localStorage.removeItem(STORAGE_KEYS.PROFILE);
    } catch (_) {}
    el.customerName.value = "";
    el.phoneNumber.value = "";
    el.designation.value = "";
    el.department.value = "";
    el.floorNo.value = "";
    el.clearProfileBtn.hidden = true;
    updateSummaryAndTotals();
    el.customerName.focus();
  }

  /* ========================================================================
     Order Submission & Offline Queue Sync
     ======================================================================== */

  function formatDateYMD(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  }

  function generateFallbackOrderId(date, isOffline) {
    const ymd = formatDateYMD(date);
    if (isOffline) {
      return `AO${ymd}-PENDING`;
    }
    let nextSeq = 1;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_SEQ);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.ymd === ymd && Number.isInteger(parsed.seq)) {
        nextSeq = parsed.seq + 1;
      }
      localStorage.setItem(STORAGE_KEYS.LOCAL_SEQ, JSON.stringify({ ymd, seq: nextSeq }));
    } catch (_) {}
    const seqStr = String(nextSeq).padStart(3, "0");
    return `AO${ymd}-${seqStr}`;
  }

  function buildOrderPayload() {
    const now = new Date();
    const formattedTs = formatOrderTimestamp(now);
    const milkQty = state.quantities.milk;
    const yogurtQty = state.quantities.yogurt;
    const mathaQty = state.quantities.matha;
    const milkAmount = computeItemAmount("milk", milkQty);
    const yogurtAmount = computeItemAmount("yogurt", yogurtQty);
    const mathaAmount = computeItemAmount("matha", mathaQty);
    const totalBill = milkAmount + yogurtAmount + mathaAmount;
    const paymentMethod = el.paymentMethod.value;
    const transactionId = paymentMethod === "bKash" ? el.transactionId.value.trim().toUpperCase() : "";

    return {
      orderId: "",
      timestamp: formattedTs,
      name: el.customerName.value.trim(),
      phoneNumber: el.phoneNumber.value.trim(),
      designation: el.designation.value.trim(),
      department: el.department.value.trim(),
      floorNo: el.floorNo.value.trim(),
      milkQty,
      milkAmount,
      yogurtQty,
      yogurtAmount,
      mathaQty,
      mathaAmount,
      totalBill,
      paymentMethod,
      transactionId,
      source: "Anwar Organic HQ PWA"
    };
  }

  async function sendPayloadToBackend(payload) {
    const endpoint = (CFG.GOOGLE_APPS_SCRIPT_URL || "").trim();
    if (!endpoint) {
      return { mode: "demo", ok: true };
    }

    // text/plain avoids CORS preflight OPTIONS while sending JSON to Apps Script doPost(e)
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow"
    });

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`);
    }

    let json = null;
    try {
      json = await response.json();
    } catch (_) {
      return { mode: "live", ok: true };
    }

    if (json && json.status === "error") {
      throw new Error(json.message || "Unable to record order in Google Sheets");
    }

    return { mode: "live", ok: true, serverData: json };
  }

  function getPendingQueue() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PENDING_QUEUE);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function savePendingQueue(queue) {
    try {
      localStorage.setItem(STORAGE_KEYS.PENDING_QUEUE, JSON.stringify(queue));
    } catch (_) {}
    renderSyncBanner();
  }

  function enqueueOfflineOrder(payload) {
    const queue = getPendingQueue();
    queue.push(payload);
    savePendingQueue(queue);
  }

  function renderSyncBanner() {
    const queue = getPendingQueue();
    if (queue.length === 0) {
      el.syncBanner.hidden = true;
      return;
    }
    el.syncBanner.hidden = false;
    el.syncBannerMsg.textContent =
      queue.length === 1
        ? "1 offline order waiting to sync to Google Sheets"
        : `${queue.length} offline orders waiting to sync to Google Sheets`;
  }

  async function flushPendingQueue() {
    const endpoint = (CFG.GOOGLE_APPS_SCRIPT_URL || "").trim();
    if (!endpoint || !navigator.onLine) return;

    const queue = getPendingQueue();
    if (queue.length === 0) return;

    el.retrySyncBtn.disabled = true;
    el.retrySyncBtn.textContent = "Syncing...";

    const remaining = [];
    for (const order of queue) {
      try {
        await sendPayloadToBackend(order);
      } catch (_) {
        remaining.push(order);
      }
    }

    savePendingQueue(remaining);
    el.retrySyncBtn.disabled = false;
    el.retrySyncBtn.textContent = "Sync Now";
  }

  function setSubmittingState(loading) {
    state.isSubmitting = loading;
    el.orderNowBtn.disabled = loading;
    el.orderNowText.textContent = loading ? "Placing Order..." : "Order Now";
    el.orderNowArrow.hidden = loading;
    el.orderNowSpinner.hidden = !loading;
  }

  function showConfirmationModal(payload, syncNote) {
    const orderedItems = [];
    if (payload.milkQty > 0) orderedItems.push(`Milk: ${formatQty(payload.milkQty)} Liter(s)`);
    if (payload.yogurtQty > 0) orderedItems.push(`Yogurt: ${formatQty(payload.yogurtQty)} Kg`);
    if (payload.mathaQty > 0) orderedItems.push(`Matha: ${formatQty(payload.mathaQty)} Liter(s)`);

    const paymentDisplay =
      payload.paymentMethod === "bKash" && payload.transactionId
        ? `bKash (${payload.transactionId})`
        : payload.paymentMethod;

    const displayOrderId = payload.orderId || generateFallbackOrderId(new Date(), false);
    el.confirmOrderIdValue.textContent = displayOrderId;
    el.copyOrderIdBtn.dataset.copy = displayOrderId;
    el.copyOrderIdBtn.setAttribute("aria-label", `Copy Order ID ${displayOrderId}`);
    el.copyOrderIdBtn.classList.remove("is-copied");
    const copySpan = el.copyOrderIdBtn.querySelector("span");
    if (copySpan) copySpan.textContent = "Copy";

    el.confirmReceipt.innerHTML = `
      <div class="confirm-receipt__row">
        <span class="confirm-receipt__label">Timestamp</span>
        <span class="confirm-receipt__val mono">${escapeHtml(payload.timestamp)}</span>
      </div>
      <div class="confirm-receipt__row">
        <span class="confirm-receipt__label">Customer</span>
        <span class="confirm-receipt__val">${escapeHtml(payload.name)} · ${escapeHtml(payload.floorNo)}</span>
      </div>
      <div class="confirm-receipt__row">
        <span class="confirm-receipt__label">Items</span>
        <span class="confirm-receipt__val">${escapeHtml(orderedItems.join(", "))}</span>
      </div>
      <div class="confirm-receipt__row">
        <span class="confirm-receipt__label">Payment</span>
        <span class="confirm-receipt__val">${escapeHtml(paymentDisplay)}</span>
      </div>
      <div class="confirm-receipt__row confirm-receipt__row--total">
        <span class="confirm-receipt__label">Total Bill</span>
        <span class="confirm-receipt__val mono">${escapeHtml(formatTk(payload.totalBill))}</span>
      </div>
    `;

    if (syncNote) {
      el.confirmSyncNote.textContent = syncNote;
      el.confirmSyncNote.hidden = false;
    } else {
      el.confirmSyncNote.hidden = true;
    }

    el.confirmationModal.hidden = false;
    document.body.style.overflow = "hidden";
    el.newOrderBtn.focus();
  }

  function closeConfirmationModalAndReset() {
    el.confirmationModal.hidden = true;
    document.body.style.overflow = "";

    // Reset quantities and payment selection, keeping employee profile ready for next order
    for (const key of ["milk", "yogurt", "matha"]) {
      state.quantities[key] = 0;
      el.qtyInputs[key].value = "0";
      setItemError(key, "");
      syncProductRowUI(key);
    }

    el.paymentMethod.value = "";
    el.transactionId.value = "";
    el.bkashPanel.hidden = true;
    el.transactionId.required = false;
    el.generalItemsErr.textContent = "";
    el.submitErrorBanner.hidden = true;

    updateLiveTimestamp();
    updateSummaryAndTotals();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (state.isSubmitting) return;

    el.submitErrorBanner.hidden = true;
    updateLiveTimestamp();

    if (!validateForm()) return;

    const payload = buildOrderPayload();
    saveEmployeeProfile();
    setSubmittingState(true);

    try {
      if (!navigator.onLine && (CFG.GOOGLE_APPS_SCRIPT_URL || "").trim()) {
        payload.orderId = generateFallbackOrderId(new Date(), true);
        enqueueOfflineOrder(payload);
        showConfirmationModal(
          payload,
          "You appear to be offline. Your order has been saved and will receive its final Order ID automatically when synced."
        );
        return;
      }

      const result = await sendPayloadToBackend(payload);
      if (result.mode === "demo") {
        payload.orderId = generateFallbackOrderId(new Date(), false);
        showConfirmationModal(
          payload,
          "Preview mode: Add your deployed Google Apps Script URL to config.js to record live orders into Google Sheets."
        );
      } else {
        if (result.serverData && result.serverData.orderId) {
          payload.orderId = result.serverData.orderId;
        } else {
          payload.orderId = generateFallbackOrderId(new Date(), false);
        }
        if (result.serverData && result.serverData.timestamp) {
          payload.timestamp = result.serverData.timestamp;
        }
        showConfirmationModal(payload, "");
      }
    } catch (err) {
      if (!navigator.onLine) {
        payload.orderId = generateFallbackOrderId(new Date(), true);
        enqueueOfflineOrder(payload);
        showConfirmationModal(
          payload,
          "Connection interrupted. Your order has been queued locally and will receive its final Order ID automatically when synced."
        );
      } else {
        el.submitErrorBanner.textContent =
          err && err.message
            ? `Could not submit order: ${err.message}. Please try again or call ${CFG.CONTACT_PHONE_DISPLAY || "01760967766"}.`
            : "Could not submit order. Please check your connection and try again.";
        el.submitErrorBanner.hidden = false;
      }
    } finally {
      setSubmittingState(false);
    }
  }

  /* ========================================================================
     Copy to Clipboard (bKash Number & Reference)
     ======================================================================== */

  async function copyText(button, text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const temp = document.createElement("textarea");
        temp.value = text;
        temp.setAttribute("readonly", "");
        temp.style.position = "fixed";
        temp.style.opacity = "0";
        document.body.appendChild(temp);
        temp.select();
        document.execCommand("copy");
        document.body.removeChild(temp);
      }

      const labelSpan = button.querySelector("span");
      const original = labelSpan ? labelSpan.textContent : "Copy";
      button.classList.add("is-copied");
      if (labelSpan) labelSpan.textContent = "Copied";

      setTimeout(() => {
        button.classList.remove("is-copied");
        if (labelSpan) labelSpan.textContent = original;
      }, 1800);
    } catch (_) {
      // Fallback: no-op
    }
  }

  /* ========================================================================
     PWA Install Handling & Service Worker
     ======================================================================== */

  function isStandaloneMode() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
  }

  function updateInstallButtonState() {
    if (isStandaloneMode()) {
      el.installAppBtn.classList.add("is-installed");
      el.installAppLabel.textContent = "App Installed";
      el.installAppBtn.disabled = true;
    }
  }

  function openInstallGuideModal() {
    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);

    let steps = [];
    if (isIOS) {
      steps = [
        "Tap the <strong>Share</strong> icon in Safari's toolbar.",
        "Scroll down and tap <strong>Add to Home Screen</strong>.",
        "Tap <strong>Add</strong> to place Anwar Organic on your home screen."
      ];
    } else if (isAndroid) {
      steps = [
        "Tap the browser menu icon (<strong>⋮</strong>) in the top right.",
        "Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.",
        "Confirm <strong>Install</strong> to launch Anwar Organic like an app."
      ];
    } else {
      steps = [
        "Click the <strong>Install</strong> icon in your browser's address bar (or open the browser menu).",
        "Select <strong>Install Anwar Organic</strong>.",
        "Launch it directly from your desktop or taskbar for daily HQ orders."
      ];
    }

    el.installStepsList.innerHTML = steps.map((s) => `<li>${s}</li>`).join("");
    el.installModal.hidden = false;
    document.body.style.overflow = "hidden";
    el.closeInstallModalBtn.focus();
  }

  function closeInstallGuideModal() {
    el.installModal.hidden = true;
    document.body.style.overflow = "";
    el.installAppBtn.focus();
  }

  async function handleInstallClick() {
    if (isStandaloneMode()) return;

    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      try {
        const choice = await state.deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          el.installAppBtn.classList.add("is-installed");
          el.installAppLabel.textContent = "Installing...";
        }
      } catch (_) {}
      state.deferredInstallPrompt = null;
      return;
    }

    openInstallGuideModal();
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {
          // Service worker registration skipped (e.g. file:// protocol)
        });
      });
    }
  }

  /* ========================================================================
     Event Wiring & Initialization
     ======================================================================== */

  function bindEvents() {
    // Live customer fields -> summary sync + error clearing
    const liveFields = [
      { input: el.customerName, errId: "err-customerName" },
      { input: el.phoneNumber, errId: "err-phoneNumber" },
      { input: el.designation, errId: "err-designation" },
      { input: el.department, errId: "err-department" },
      { input: el.floorNo, errId: "err-floorNo" },
      { input: el.transactionId, errId: "err-transactionId" }
    ];

    for (const item of liveFields) {
      item.input.addEventListener("input", () => {
        setFieldError(item.input, item.errId, "");
        updateSummaryAndTotals();
      });
    }

    el.clearProfileBtn.addEventListener("click", clearEmployeeProfile);

    // Product top & bottom stepper buttons
    document.querySelectorAll(".stepper__btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const product = btn.dataset.product;
        const dir = btn.dataset.action === "inc" ? 1 : -1;
        stepProduct(product, dir);
      });
    });

    // Manual quantity inputs + arrow key support
    for (const key of ["milk", "yogurt", "matha"]) {
      const input = el.qtyInputs[key];
      input.addEventListener("input", () => handleManualQtyInput(key, false));
      input.addEventListener("blur", () => handleManualQtyInput(key, true));
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp") {
          e.preventDefault();
          stepProduct(key, 1);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          stepProduct(key, -1);
        }
      });
      input.addEventListener("focus", () => input.select());
    }

    // Payment method dropdown
    el.paymentMethod.addEventListener("change", handlePaymentMethodChange);

    // Copy buttons inside bKash panel
    document.querySelectorAll(".btn-copy").forEach((btn) => {
      btn.addEventListener("click", () => copyText(btn, btn.dataset.copy || ""));
    });

    // Form submit
    el.form.addEventListener("submit", handleFormSubmit);

    // Confirmation modal
    el.newOrderBtn.addEventListener("click", closeConfirmationModalAndReset);

    // PWA install events
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
    });

    window.addEventListener("appinstalled", () => {
      state.deferredInstallPrompt = null;
      el.installAppBtn.classList.add("is-installed");
      el.installAppLabel.textContent = "App Installed";
      el.installAppBtn.disabled = true;
    });

    el.installAppBtn.addEventListener("click", handleInstallClick);
    el.closeInstallModalBtn.addEventListener("click", closeInstallGuideModal);
    el.installModal.addEventListener("click", (e) => {
      if (e.target === el.installModal) closeInstallGuideModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !el.installModal.hidden) {
        closeInstallGuideModal();
      }
    });

    // Offline queue sync triggers
    el.retrySyncBtn.addEventListener("click", flushPendingQueue);
    window.addEventListener("online", flushPendingQueue);
  }

  function init() {
    loadEmployeeProfile();
    updateLiveTimestamp();
    setInterval(updateLiveTimestamp, 1000);

    for (const key of ["milk", "yogurt", "matha"]) {
      syncProductRowUI(key);
    }

    updateSummaryAndTotals();
    updateInstallButtonState();
    renderSyncBanner();
    bindEvents();
    registerServiceWorker();

    if (navigator.onLine) {
      flushPendingQueue();
    }
  }

  init();
})();
