/**
 * ============================================================================
 * Anwar Organic — Daily HQ Sales Tracking Backend (Google Apps Script)
 * ============================================================================
 *
 * Writes every incoming order atomically to BOTH sheets inside the target
 * spreadsheet ("Dairy Sales HQ"):
 *   1. "Website Data" — Full formatted raw order log (Columns A to Q)
 *                       with daily sequential Order IDs: AOYYYYMMDD-001, -002...
 *   2. "Orderlist"    — Structured A:L rows matching your Row 1 headers
 *                       (leaves your Status & Notes columns M:N untouched):
 *                       A: Timestamp (DD/MM/YYYY HH:MMam/pm)
 *                       B: Order ID (AOYYYYMMDD-001)
 *                       C: Name
 *                       D: Phone Number
 *                       E: Designation
 *                       F: Department
 *                       G: Floor No.
 *                       H: Milk Qty
 *                       I: Yogurt Qty
 *                       J: Matha Qty
 *                       K: Total Bill
 *                       L: Payment Method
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
  "Order ID",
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

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const websiteDataSheet = ensureWebsiteDataSheet(ss);
    const orderListSheet = ensureOrderListSheet(ss);

    const validated = validateAndNormalizeOrder(data, websiteDataSheet);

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
 * Generates daily sequential Order ID: AOYYYYMMDD-001, AOYYYYMMDD-002, ...
 * Runs inside LockService so concurrent orders never receive duplicate IDs.
 */
function generateNextOrderId(websiteDataSheet, date) {
  const dateStr = Utilities.formatDate(date, TIMEZONE, "yyyyMMdd");
  const prefix = "AO" + dateStr + "-";
  const pattern = new RegExp("^AO" + dateStr + "-(\\d+)$");

  let maxSeq = 0;
  const lastRow = websiteDataSheet.getLastRow();
  if (lastRow >= 2) {
    const existingIds = websiteDataSheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < existingIds.length; i++) {
      var idVal = String(existingIds[i][0] || "").trim();
      var match = idVal.match(pattern);
      if (match) {
        var seq = parseInt(match[1], 10);
        if (!isNaN(seq) && seq > maxSeq) {
          maxSeq = seq;
        }
      }
    }
  }

  const nextSeq = maxSeq + 1;
  const seqStr = nextSeq < 1000 ? ("000" + nextSeq).slice(-3) : String(nextSeq);
  return prefix + seqStr;
}

/**
 * Validates quantities, enforces business rules, assigns sequential Order ID,
 * and recomputes Total Bill server-side.
 */
function validateAndNormalizeOrder(data, websiteDataSheet) {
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
    "bKash",
    "Due"
  ];
  if (allowedMethods.indexOf(paymentMethod) === -1) {
    throw new Error("Invalid payment method.");
  }

  if (paymentMethod === "bKash" && !transactionId) {
    throw new Error("Transaction ID is required for bKash payments.");
  }

  // Exact official formula:
  // Milk: 100 Tk per Liter  (50 Tk per 0.5 Liter)
  // Yogurt: 300 Tk per Kg   (300 Tk per 1 Kg)
  // Matha: 200 Tk per Liter (100 Tk per 0.5 Liter)
  const milkAmount = Math.round(milkQty * 2) * 50;
  const yogurtAmount = Math.round(yogurtQty) * 300;
  const mathaAmount = Math.round(mathaQty * 2) * 100;
  const totalBill = milkAmount + yogurtAmount + mathaAmount;

  const now = new Date();
  const formattedTimestamp = formatDhakaTimestamp(now);
  const orderId = generateNextOrderId(websiteDataSheet, now);

  return {
    orderId: orderId,
    timestamp: formattedTimestamp,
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
      155, 160, 165, 130, 150, 150, 100,
      100, 120, 110, 130, 105, 125, 120, 175, 165, 165
    ];
    for (var i = 0; i < widths.length; i++) {
      sheet.setColumnWidth(i + 1, widths[i]);
    }
  }

  return sheet;
}

/**
 * Ensures "Orderlist" sheet exists. Preserves your manually entered A1:L1 headers
 * (as well as Status/Notes in M1:N1). If Column B is still "Name" (pre-migration),
 * automatically inserts "Order ID" between Timestamp (Col A) and Name (Col C).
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

  const firstRowValues = sheet.getRange(1, 1, 1, 12).getValues()[0];
  const hasHeader = firstRowValues.some(function (cell) {
    return String(cell).trim() !== "";
  });

  // Only populate A1:L1 if completely blank (never overwrites user-created headers)
  if (!hasHeader) {
    const headerRange = sheet.getRange(1, 1, 1, 12);
    headerRange.setValues([ORDER_LIST_DEFAULT_HEADERS]);
    headerRange
      .setBackground("#127441")
      .setFontColor("#FFFFFF")
      .setFontWeight("bold")
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle");
    sheet.setFrozenRows(1);
    return sheet;
  }

  // Safe one-time migration: if A1 is Timestamp and B1 is Name, insert Order ID at Column B
  const colA = String(firstRowValues[0] || "").trim().toLowerCase();
  const colB = String(firstRowValues[1] || "").trim().toLowerCase();
  if (colA === "timestamp" && colB === "name") {
    sheet.insertColumnAfter(1);
    sheet.getRange(1, 2).setValue("Order ID");
    sheet.setColumnWidth(2, 155);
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
 * Appends a well-formatted raw record to "Website Data" (Columns A:Q)
 */
function appendToWebsiteData(sheet, order) {
  const nextRow = findNextEmptyRowInColumns(sheet, WEBSITE_DATA_HEADERS.length);
  const rowData = [
    order.orderId,       // A (1): Order ID (AOYYYYMMDD-001)
    order.timestamp,     // B (2): Timestamp (DD/MM/YYYY HH:MMam/pm)
    order.name,          // C (3): Name
    order.phoneNumber,   // D (4): Phone Number
    order.designation,   // E (5): Designation
    order.department,    // F (6): Department
    order.floorNo,       // G (7): Floor No.
    order.milkQty,       // H (8): Milk Qty (L)
    order.milkAmount,    // I (9): Milk Amount (Tk)
    order.yogurtQty,     // J (10): Yogurt Qty (Kg)
    order.yogurtAmount,  // K (11): Yogurt Amount (Tk)
    order.mathaQty,      // L (12): Matha Qty (L)
    order.mathaAmount,   // M (13): Matha Amount (Tk)
    order.totalBill,     // N (14): Total Bill (Tk)
    order.paymentMethod, // O (15): Payment Method
    order.transactionId, // P (16): bKash Transaction ID
    order.source         // Q (17): Source
  ];

  const rowRange = sheet.getRange(nextRow, 1, 1, rowData.length);
  // Set plain-text format on Order ID, Timestamp, Phone, Floor & TrxID BEFORE writing
  sheet.getRange(nextRow, 1).setNumberFormat("@");
  sheet.getRange(nextRow, 2).setNumberFormat("@");
  sheet.getRange(nextRow, 4).setNumberFormat("@");
  sheet.getRange(nextRow, 7).setNumberFormat("@");
  sheet.getRange(nextRow, 16).setNumberFormat("@");

  rowRange.setValues([rowData]);

  // Apply clean visual formatting for readability
  const rowBg = nextRow % 2 === 0 ? "#FFFFFF" : "#F5F9F6";
  rowRange
    .setBackground(rowBg)
    .setFontColor("#18201B")
    .setVerticalAlignment("middle")
    .setBorder(true, true, true, true, true, true, "#E0E7E2", SpreadsheetApp.BorderStyle.SOLID);

  sheet.getRange(nextRow, 8).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 9).setNumberFormat("#,##0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 10).setNumberFormat("0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 11).setNumberFormat("#,##0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 12).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 13).setNumberFormat("#,##0").setHorizontalAlignment("right");
  sheet
    .getRange(nextRow, 14)
    .setNumberFormat("#,##0")
    .setFontWeight("bold")
    .setFontColor("#127441")
    .setHorizontalAlignment("right");

  return nextRow;
}

/**
 * Appends Columns A:L to "Orderlist" without modifying Row 1 headers or Columns M+.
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

  const nextRow = findNextEmptyRowInColumns(sheet, 12);
  const rowData = [
    order.timestamp,                 // A (1):  Timestamp (DD/MM/YYYY HH:MMam/pm)
    order.orderId,                   // B (2):  Order ID (AOYYYYMMDD-001)
    order.name,                      // C (3):  Name
    order.phoneNumber,               // D (4):  Phone Number
    order.designation,               // E (5):  Designation
    order.department,                // F (6):  Department
    order.floorNo,                   // G (7):  Floor No.
    order.milkQty,                   // H (8):  Milk Qty
    order.yogurtQty,                 // I (9):  Yogurt Qty
    order.mathaQty,                  // J (10): Matha Qty
    order.totalBill,                 // K (11): Total Bill
    order.paymentMethodForOrderList  // L (12): Payment Method
  ];

  // Protect Timestamp, Order ID, Phone Number, and Floor No. as text before writing
  sheet.getRange(nextRow, 1).setNumberFormat("@");
  sheet.getRange(nextRow, 2).setNumberFormat("@");
  sheet.getRange(nextRow, 4).setNumberFormat("@");
  sheet.getRange(nextRow, 7).setNumberFormat("@");

  const rowRange = sheet.getRange(nextRow, 1, 1, 12);
  rowRange.setValues([rowData]);
  rowRange.setVerticalAlignment("middle");

  sheet.getRange(nextRow, 8).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 9).setNumberFormat("0").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 10).setNumberFormat("0.#").setHorizontalAlignment("right");
  sheet.getRange(nextRow, 11).setNumberFormat("#,##0").setHorizontalAlignment("right");

  return nextRow;
}

function createJsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
