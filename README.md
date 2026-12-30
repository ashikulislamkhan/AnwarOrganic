# Anwar Organic — Daily HQ Sales Tracking PWA

Progressive Web App for Anwar Organic's daily headquarters dairy ordering and sales tracking.

- **Live URL:** https://ashikulislamkhan.github.io/AnwarOrganic/
- **Pickup Location:** The Reception (14th Floor)
- **Delivery Hours:** 02:00pm to 05:00pm
- **Support Contact:** [01760967766](tel:+8801760967766)

## Products & Pricing Rules

| Item | Unit | Minimum Order | Allowed Step | Price |
| --- | --- | --- | --- | --- |
| Milk | Liter(s) | 0.5 | Multiples of 0.5 (0.5, 1, 1.5...) | 100 Tk per Liter (50 Tk / 0.5 L) |
| Yogurt | Kg | 1 | Whole numbers (1, 2, 3...) | 300 Tk per Kg |
| Matha | Liter(s) | 0.5 | Multiples of 0.5 (0.5, 1, 1.5...) | 200 Tk per Liter (100 Tk / 0.5 L) |

## Payment Methods

- **Cash (Reception)**
- **Cash (Business Analyst)**
- **bKash** — Personal `01753932582` (`SEND MONEY`), Reference: `AnwarOrganic`, required `Transaction ID`
- **Due**

## Connecting the Google Sheets Backend (`Code.gs`)

Every submitted order automatically logs to both tabs of your **Dairy Sales HQ** spreadsheet (`1nggvIMbCElLXczbHrSN5DpV7_nSqLkAVGaG21yvyv1I`):
- **`Website Data`** — Full formatted raw record (daily sequential Order ID `AOYYYYMMDD-001`, Timestamp, customer fields, item quantities & subtotals, Total Bill, Payment Method, bKash Transaction ID, Source).
- **`Orderlist`** — Automatically appends Columns `A:L` (`Timestamp` in `DD/MM/YYYY HH:MMam/pm`, `Order ID`, `Name`, `Phone Number`, `Designation`, `Department`, `Floor No.`, `Milk Qty`, `Yogurt Qty`, `Matha Qty`, `Total Bill`, `Payment Method`) while preserving your Row 1 headers and leaving `Status` (Col M) and `Notes` (Col N) untouched.

### 2-Minute Apps Script Setup

1. Open the spreadsheet as the owner (`aikhan.work@outlook.com`) and go to **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with the [`Code.gs`](./Code.gs) file from this repository and click **Save**.
3. Click **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Click **Deploy**, authorize the script when prompted, and copy the Web App URL (ends with `/exec`).
5. Paste that URL into `GOOGLE_APPS_SCRIPT_URL` in [`config.js`](./config.js) and push the update.
