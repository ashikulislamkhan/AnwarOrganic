/**
 * ============================================================================
 * Anwar Organic — Daily HQ Sales Tracking Backend (Google Apps Script)
 * ============================================================================
 *
 * Writes every incoming order atomically to BOTH sheets inside the target
 * spreadsheet ("Dairy Sales HQ"):
 *   1. "Website Data" — Full formatted raw order log (Columns A to R)
 *   2. "Orderlist"    — Structured A:K rows matching your manual Row 1 headers
 *                       (leaves your Status & Notes columns L:M untouched):
 *                       A: Timestamp (DD/MM/YYYY HH:MMam/pm)
 *                       B: Name
 *                       C: Phone Number
 *                       D: Designation
 *                       E: Department
 *                       F: Floor No.
 *                       G: Milk Qty
 *                       H: Yogurt Qty
 *                       I: Matha Qty
 *                       J: Total Bill
 *                       K: Payment Method
 *
 * DEPLOYMENT STEPS:
 *   1. Open your Google Sheet as the owner (aikhan.work@outlook.com):
 *      https://docs.google.com/spreadsheets/d/1nggvIMbCElLXczbHrSN5DpV7_nSqLkAVGaG21yvyv1I/edit
 *   2. Click Extensions -> Apps Script.
 *   3. Replace the default code in Code.gs with this entire file and click Save.
 *   4. (Optional) Select "testSetup" from the toolbar and click Run once to
 *      authorize permissions and initialize "Website Data" headers.
 *   5. Click Deploy -> New deployment -> Select type: Web app:
 *        - Description: Anwar Organic HQ Sales v1
 *        - Execute as: Me
 *        - Who has access: Anyone
 *   6. Copy the generated Web App URL (ends with /exec) and paste it into
 *      GOOGLE_APPS_SCRIPT_URL inside config.js.
 */

const SPREADSHEET_ID = "1nggvIMbCElLXczbHrSN5DpV7_nSqLkAVGaG21yvyv1I";
const WEBSITE_DATA_SHEET_NAME = "Website Data";
const ORDER_LIST_SHEET_NAME = "Orderlist";
const ORDER_LIST_FALLBACK_NAMES = ["Orderlist", "Order List"];
const TIMEZONE = "Asia/Dhaka";

const WEBSITE_DATA_HEADERS = [
  "Order ID",
  "Timestamp",
  "ISO Timestamp",
  "Name",
  "Phone Number",
  "Designation",
  "Department",
  "Floor No.",
  "Milk Qty (L)",
  "Milk Amount (Tk)",
  "Yogurt Qty (Kg)",
  "Yogurt Amount (Tk)",
  "Matha Qty (L)",
  "Matha Amount (Tk)",
  "Total Bill (Tk)",
  "Payment Method",
  "bKash Transaction ID",
  "Source"
];

const ORDER_LIST_DEFAULT_HEADERS = [
  "Timestamp",
  "Name",
  "Phone Number",
  "Designation",
  "Department",
  "Floor No.",
  "Milk Qty",
  "Yogurt Qty",
  "Matha Qty",
  "Total Bill",
  "Payment Method"
];

/**
 * Health check endpoint (GET)
 */
function doGet() {
  return createJsonResponse({
    status: "active",
    service: "Anwar Organic Daily HQ Sales Tracking API",
    sheets: [WEBSITE_DATA_SHEET_NAME, ORDER_LIST_SHEET_NAME],
    serverTime: formatDhakaTimestamp(new Date())
  });
}

/**
 * Order submission endpoint (POST)
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({
        status: "error",
        message: "Empty request body."
      });
    }

    const data = JSON.parse(e.postData.contents);
    const validated = validateAndNormalizeOrder(data);

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const websiteDataSheet = ensureWebsiteDataSheet(ss);
    const orderListSheet = ensureOrderListSheet(ss);

    const websiteRowIndex = appendToWebsiteData(websiteDataSheet, validated);
    const orderListRowIndex = appendToOrderList(orderListSheet, validated);

    SpreadsheetApp.flush();

    return createJsonResponse({
      status: "success",
      message: "Order recorded in Website Data and Order List.",
      orderId: validated.orderId,
      timestamp: validated.timestamp,
      totalBill: validated.totalBill,
      websiteDataRow: websiteRowIndex,
      orderListRow: orderListRowIndex
    });
  } catch (err) {
    Logger.log("doPost error: " + (err && err.stack ? err.stack : err));
    return createJsonResponse({
      status: "error",
      message: err && err.message ? err.message : "Failed to save order."
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Run once manually from the Apps Script editor to verify permissions & sheet headers.
 */
function testSetup() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const ws = ensureWebsiteDataSheet(ss);
  const ol = ensureOrderListSheet(ss);
  Logger.log("Setup verified. Sheets ready: " + ws.getName() + ", " + ol.getName());
}

/**
 * Validates quantities, enforces business rules, and recomputes Total Bill server-side.
 */
function validateAndNormalizeOrder(data) {
  const name = cleanText(data.name);
  const phoneNumber = cleanText(data.phoneNumber);
  const designation = cleanText(data.designation);
  const department = cleanText(data.department);
  const floorNo = cleanText(data.floorNo);
  const paymentMethod = cleanText(data.paymentMethod);
  const transactionId = cleanText(data.transactionId).toUpperCase();

  if (!name || !phoneNumber || !designation || !department || !floorNo) {
    throw new Error("All customer details (Name, Phone Number, Designation, Department, Floor No.) are required.");
  }

  const milkQty = parseAndValidateQty(data.milkQty, 0.5, 0.5, "Milk");
  const yogurtQty = parseAndValidateQty(data.yogurtQty, 1, 1, "Yogurt");
  const mathaQty = parseAndValidateQty(data.mathaQty, 0.5, 0.5, "Matha");

  if (milkQty === 0 && yogurtQty === 0 && mathaQty === 0) {
    throw new Error("At least one dairy item must be ordered.");
  }

  const allowedMethods = [
    "Cash (Reception)",
    "Cash (Business Analyst)",
    "bKash"
  ];
  if (allowedMethods.indexOf(paymentMethod) === -1) {
    throw new Error("Invalid payment method.");
  }

  if (paymentMethod === "bKash" && !transactionId) {
    throw new Error("Transaction ID is required for bKash payments.");
  }

  // Exact official formula:
  // Milk: 50 Tk per 0.5 Liter  (= 100 Tk / Liter)
  // Yogurt: 300 Tk per 1 Kg    (= 300 Tk / Kg)
  // Matha: 100 Tk per 0.5 Liter (= 200 Tk / Liter)
  const milkAmount = Math.round(milkQty * 2) * 50;
  const yogurtAmount = Math.round(yogurtQty) * 300;
  const mathaAmount = Math.round(mathaQty * 2) * 100;
  const totalBill = milkAmount + yogurtAmount + mathaAmount;

  const now = new Date();
  const formattedTimestamp = formatDhakaTimestamp(now);
  const isoTimestamp = Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  const orderId =
    cleanText(data.orderId) ||
    "AO-" + Utilities.formatDate(now, TIMEZONE, "yyyyMMdd-HHmmss") + "-" + Math.floor(100 + Math.random() * 900);

  return {
    orderId: orderId,
    timestamp: formattedTimestamp,
    isoTimestamp: isoTimestamp,
    name: name,
    phoneNumber: phoneNumber,
    designation: designation,
    department: department,
    floorNo: floorNo,
    milkQty: milkQty,
    milkAmount: milkAmount,
    yogurtQty: yogurtQty,
    yogurtAmount: yogurtAmount,
    mathaQty: mathaQty,
    mathaAmount: mathaAmount,
    totalBill: totalBill,
    paymentMethod: paymentMethod,
    paymentMethodForOrderList:
      paymentMethod === "bKash" && transactionId
        ? "bKash (TrxID: " + transactionId + ")"
        : paymentMethod,
    transactionId: paymentMethod === "bKash" ? transactionId : "",
    source: cleanText(data.source) || "Anwar Organic HQ PWA"
  };
}

function parseAndValidateQty(raw, minOrder, step, label) {
  const num = Number(raw || 0);
  if (!isFinite(num) || num < 0) {
    throw new Error("Invalid quantity for " + label + ".");
  }
  if (num === 0) return 0;
  if (num < minOrder) {
    throw new Error(label + " minimum quantity is " + minOrder + ".");
  }
  const scale = Math.round(1 / step);
  const scaled = num * scale;
  if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
    throw new Error(label + " quantity must be a multiple of " + step + ".");
  }
  return Math.round(scaled) / scale;
}

/**
 * Formats Date into exact DD/MM/YYYY HH:MMam/pm in Asia/Dhaka timezone
 * Example: 30/12/2026 02:15pm
 */
function formatDhakaTimestamp(date) {
  const formatted = Utilities.formatDate(date, TIMEZONE, "dd/MM/yyyy hh:mma");
  return formatted.replace("AM", "am").replace("PM", "pm");
}

function cleanText(val) {
  return String(val == null ? "" : val).trim();
}

/**
 * Ensures "Website Data" sheet exists and has formatted headers if Row 1 is empty.
 */
function ensureWebsiteDataSheet(ss) {
  let sheet = ss.getSheetByName(WEBSITE_DATA_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(WEBSITE_DATA_SHEET_NAME);
  }

  const firstRowValues = sheet
    .getRange(1, 1, 1, WEBSITE_DATA_HEADERS.length)
    .getValues()[0];
  const hasHeader = firstRowValues.some(function (cell) {
    return String(cell).trim() !== "";
  });

  if (!hasHeader) {
    const headerRange = sheet.getRange(1, 1, 1, WEBSITE_DATA_HEADERS.length);
    headerRange.setValues([WEBSITE_DATA_HEADERS]);
    headerRange
      .setBackground("#127441")
      .setFontColor("#FFFFFF")
      .setFontWeight("bold")
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle")
      .setWrap(true);
    sheet.setRowHeight(1, 34);
    sheet.setFrozenRows(1);

    const widths = [
      160, 160, 190, 165, 130, 150, 150, 100,
      100, 120, 110, 130, 105, 125, 120, 175, 165, 165
    ];
    for (var i = 0; i < widths.length; i++) {
      sheet.setColumnWidth(i + 1, widths[i]);
    }
  }

  return sheet;
}

/**
 * Ensures "Orderlist" sheet exists. Preserves your manually entered A1:K1 headers
 * (as well as Status/Notes in L1:M1).
 */
function ensureOrderListSheet(ss) {
  let sheet = null;
  for (var i = 0; i < ORDER_LIST_FALLBACK_NAMES.length; i++) {
    sheet = ss.getSheetByName(ORDER_LIST_FALLBACK_NAMES[i]);
    if (sheet) break;
  }
  if (!sheet) {
    sheet = ss.insertSheet(ORDER_LIST_SHEET_NAME);
  }

  const firstRowValues = sheet.getRange(1, 1, 1, 11).getValues()[0];
  const hasHeader = firstRowValues.some(function (cell) {
    return String(cell).trim() !== "";
  });

  // Only populate A1:K1 if completely blank (never overwrites user-created headers)
  if (!hasHeader) {
    const headerRange = sheet.getRange(1, 1, 1, 11);
    headerRange.setValues([ORDER_LIST_DEFAULT_HEADERS]);
    headerRange
      .setBackground("#127441")
      .setFontColor("#FFFFFF")
      .setFontWeight("bold")
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle");
    sheet.setFrozenRows(1);
  }

  return sheet;
}

/**
 * Finds the next empty row looking strictly within columns 1..numCols so any
 * formulas or summary tables placed to the right are never disturbed.
 */
function findNextEmptyRowInColumns(sheet, numCols) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 1) return 2;

  const values = sheet.getRange(1, 1, lastRow, numCols).getValues();
  for (var r = values.length - 1; r >= 0; r--) {
    var rowHasData = values[r].some(function (cell) {
      return String(cell).trim() !== "";
    });
    if (rowHasData) {
      return r + 2; // 1-indexed next row
    }
  }
  return 2;
}

/**
 * Appends a well-formatted raw record to "Website Data" (Columns A:R)
 */
function appendToWebsiteData(sheet, order) {
  const nextRow = findNextEmptyRowInColumns(sheet, WEBSITE_DATA_HEADERS.length);
  const rowData = [
    order.orderId,
    order.timestamp,
    order.isoTimestamp,
    order.name,
    order.phoneNumber,
    order.designation,
    order.department,
    order.floorNo,
    order.milkQty,
    order.milkAmount,
    order.yogurtQty,
    order.yogurtAmount,
    order.mathaQty,
    order.mathaAmount,
    order.totalBill,
    order.paymentMethod,
    order.transactionId,
    order.source
  ];

  const rowRange = sheet.getRange(nextRow, 1, 1, rowData.length);
  // Set plain-text format on Timestamp & Phone BEFORE writing so Sheets keeps DD/MM/YYYY and leading 0
  sheet.getRange(nextRow, 2).setNumberFormat("@");
  sheet.getRange(nextRow, 5).setNumberFormat("@");
  sheet.getRange(nextRow, 8).setNumberFormat("@");
  sheet.getRange(nextRow, 17).setNumberFormat("@");

  rowRange.setValues([rowData]);

  // Apply clean visual formatting for readability
  const rowBg = nextRow % 2 === 0 ? "#FFFFFF" : "#F5F9F6";
  rowRange
    .setBackground(rowBg)
    .setFontColor("#18201B")
    .setVerticalAlignment("middle")
    .setBorder(true, true, true, true, true, true, "#E0E7E2", SpreadsheetApp.BorderStyle.SOLID);

  sheet.getRange(nextRow, 9).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 10).setNumberFormat("#,##0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 11).setNumberFormat("0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 12).setNumberFormat("#,##0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 13).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 14).setNumberFormat("#,##0").setHorizontalAlignment("right");
  sheet
    .getRange(nextRow, 15)
    .setNumberFormat("#,##0")
    .setFontWeight("bold")
    .setFontColor("#127441")
    .setHorizontalAlignment("right");

  return nextRow;
}

/**
 * Appends Columns A:K to "Order List" without modifying Row 1 headers or Columns L+.
 * Skips direct write only if A2 already contains an ARRAYFORMULA/QUERY pulling from Website Data.
 */
function appendToOrderList(sheet, order) {
  const a2Formula = String(sheet.getRange(2, 1).getFormula() || "").toUpperCase();
  if (
    a2Formula.indexOf("ARRAYFORMULA") !== -1 ||
    a2Formula.indexOf("QUERY(") !== -1 ||
    a2Formula.indexOf("FILTER(") !== -1
  ) {
    return -1; // Dynamic formula already auto-syncs from Website Data
  }

  const nextRow = findNextEmptyRowInColumns(sheet, 11);
  const rowData = [
    order.timestamp,                 // A: Timestamp (DD/MM/YYYY HH:MMam/pm)
    order.name,                      // B: Name
    order.phoneNumber,               // C: Phone Number
    order.designation,               // D: Designation
    order.department,                // E: Department
    order.floorNo,                   // F: Floor No.
    order.milkQty,                   // G: Milk Qty
    order.yogurtQty,                 // H: Yogurt Qty
    order.mathaQty,                  // I: Matha Qty
    order.totalBill,                 // J: Total Bill
    order.paymentMethodForOrderList  // K: Payment Method
  ];

  // Protect Timestamp, Phone Number, and Floor No. as text before writing
  sheet.getRange(nextRow, 1).setNumberFormat("@");
  sheet.getRange(nextRow, 3).setNumberFormat("@");
  sheet.getRange(nextRow, 6).setNumberFormat("@");

  const rowRange = sheet.getRange(nextRow, 1, 1, 11);
  rowRange.setValues([rowData]);
  rowRange.setVerticalAlignment("middle");

  sheet.getRange(nextRow, 7).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 8).setNumberFormat("0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 9).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 10).setNumberFormat("#,##0").setHorizontalAlignment("right");

  return nextRow;
}

function createJsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
