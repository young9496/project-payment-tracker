// Project Payment Tracker — configuration.
//
// Paste your Google OAuth client ID between the quotes to turn on Google Drive
// sync. Leave it empty to run the app with data saved only on this device.
// See README.md → "Set up Google Drive sync" for the 10-minute, no-cost steps.
window.PT_CONFIG = {
  // Example: "123456789012-abcd....apps.googleusercontent.com"
  googleClientId: "",

  // Access control. When either setting below is used, the app stays locked
  // until the person signs in with Google AND their email is approved.
  //
  // 1) A Google Sheet you edit to approve / revoke people anytime (no redeploy).
  //    Publish the sheet to the web as CSV (README → "Manage who can use it")
  //    and paste that CSV link here. Flip a row's "Allowed" to No to cut access.
  allowlistSheetUrl: "",
  //
  // 2) Always-approved emails baked in (optional). Keep yourself / admins here
  //    so you can still get in if the sheet is ever unreachable. Lower-case.
  //    Leave both this list empty AND the URL empty to let anyone use the app.
  allowedUsers: [
    "yeeyong0223@gmail.com",
  ],
  //
  // The STRONG gate is Google's own "Test users" list (see README): add the
  // same people there so no one else can even sign in.
};
