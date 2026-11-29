// Project Payment Tracker — configuration.
//
// Paste your Google OAuth client ID between the quotes to turn on Google Drive
// sync. Leave it empty to run the app with data saved only on this device.
// See README.md → "Set up Google Drive sync" for the 10-minute, no-cost steps.
window.PT_CONFIG = {
  // Example: "123456789012-abcd....apps.googleusercontent.com"
  googleClientId: "",

  // ---- Password gate (no Google Cloud needed) ----
  // Lock the whole app behind one shared password. Store the SHA-256 hash of the
  // password here (never the password itself), so the real password is NOT shown
  // in this public file. To set or change it: pick a password, get its SHA-256
  // (ask Claude, or any "sha256" tool), paste the hash below, and redeploy.
  // Leave empty ("") to keep the app open (no password).
  // Anyone with the password can get in; to cut access, change the password
  // (new hash) and redeploy — everyone must re-enter the new one.
  passwordHash: "",

  // Access control. When either setting below is used, the app stays locked
  // until the person signs in with Google AND their email is approved.
  //
  // 1) A Google Sheet you edit to approve / revoke people anytime (no redeploy).
  //    Publish the sheet to the web as CSV (README → "Manage who can use it")
  //    and paste that CSV link here. Flip a row's "Allowed" to No to cut access.
  allowlistSheetUrl: "",
  //
  // 2) Always-approved people, baked in. Two ways:
  //    - allowedUsers: plain emails (readable by anyone browsing this repo).
  //    - allowedHashes: SHA-256 of each lower-cased email, so the actual
  //      addresses are NOT shown in the public code. To add someone, hash
  //      their email (any "sha256" tool, or ask Claude) and paste the hash.
  //    Keep at least yourself approved here so you can get in if a sheet is
  //    ever unreachable. Leave everything empty (and the URL empty) to let
  //    anyone use the app.
  allowedUsers: [],
  // Temporarily OPEN for testing (device-only, no sign-in). Re-add the two
  // approved hashes here and redeploy once the Google client ID is set up.
  allowedHashes: [
    // "13e67815f6f36a20613fc5c3169630b0a36e0feb994dbb1bb81cff54a6bbe76b", // approved user 1
    // "97e8a7e7a1bed6666f091252d655528ae9963bc15c501da21d28317aa0709e91", // approved user 2
  ],
  //
  // The STRONG gate is Google's own "Test users" list (see README): add the
  // same people there so no one else can even sign in.
};
