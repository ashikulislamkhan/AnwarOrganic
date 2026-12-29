/**
 * Anwar Organic — Daily HQ Sales Tracking Configuration
 *
 * After deploying Code.gs as a Web App from your Google Sheet
 * (Extensions -> Apps Script -> Deploy -> New deployment -> Web app),
 * paste the generated /exec URL into GOOGLE_APPS_SCRIPT_URL below.
 */
window.ANWAR_ORGANIC_CONFIG = {
  GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbxTR4JRqGc0vqtfZrIUGjwL01ObP3rRARSCAdhgsRKAed-9sLr9TZazCCal8-o1kcSz/exec",
  SPREADSHEET_ID: "1nggvIMbCElLXczbHrSN5DpV7_nSqLkAVGaG21yvyv1I",
  CONTACT_PHONE_DISPLAY: "01760967766",
  CONTACT_PHONE_HREF: "tel:+8801760967766",
  DELIVERY_WINDOW: "02:00pm to 05:00pm",
  PICKUP_LOCATION: "The Reception (14th Floor)",
  BKASH: {
    NUMBER: "01753932582",
    ACCOUNT_TYPE: "bKash (Personal)",
    ACTION_TYPE: "SEND MONEY",
    REFERENCE: "AnwarOrganic"
  },
  PRODUCTS: {
    milk: {
      name: "Milk",
      unit: "Liter(s)",
      shortUnit: "L",
      minOrder: 0.5,
      step: 0.5,
      unitPricePerStep: 50,
      rateLabel: "50 Tk per 0.5 Liter"
    },
    yogurt: {
      name: "Yogurt",
      unit: "Kg",
      shortUnit: "Kg",
      minOrder: 1,
      step: 1,
      unitPricePerStep: 300,
      rateLabel: "300 Tk per 1 Kg"
    },
    matha: {
      name: "Matha",
      unit: "Liter(s)",
      shortUnit: "L",
      minOrder: 0.5,
      step: 0.5,
      unitPricePerStep: 100,
      rateLabel: "100 Tk per 0.5 Liter"
    }
  }
};
