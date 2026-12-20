# Live smoke test

Run `npm run check` first. It checks all four TypeScript configs, lints, runs Vitest, and builds. The first run may fetch the pinned Vitest runner without adding it to the app dependencies.

When AWS is connected and your test backend is available, run these checks against the demo wedding. Use test accounts and envelope photos.

1. **Login.** Sign in with a verified email. Check the displayed address, sign-out button, and email-prefix default for a blank counted-by name.
2. **Seed twice.** Open Count with no live event and verify “No wedding set up yet.” Open `?admin=1` and press **Load demo data** twice. Verify there are still two events, 25 households, and 40 historical entries, with Aman’s wedding empty. Count should become available without reloading.
3. **Manual count.** Type `R.K. Gupta`, choose the household or accept the local match, and enter `₹2,100`. Save and verify the amount is stored as 2100 and the form clears. Try an invalid amount and a valid amount over ₹1,00,000, then cancel the large-amount confirmation.
4. **Two-device duplicate.** On a second signed-in device, verify the live total updates. Save the same household and ₹2,100, choose **Save anyway** on the amber note, then check that the hard warning names the first counter. Verify **OK, skip** leaves the total unchanged. Repeat with **It’s a different envelope** and verify a suffixed entry is saved once.
5. **Soft duplicate.** Enter ₹2,110 for that household. Verify the amber note shows its existing entry. **Cancel** must preserve the form and create no entry. On retry, **Save anyway** should save the new amount.
6. **Family search and suggestion.** Find the same household by display name and alias. Check the event history and verify the suggestion uses the combined gifts from the latest event date. Toggle the preference, refresh, and confirm it persists. A family with no gifts should show “No previous shagun recorded.”
7. **AI scan.** Scan a legible envelope and a rotated phone photo. Verify the name is editable and the rotated scan is upright. Try an unsupported photo and verify the camera/JPG message. Check that manual entry still works while AI is pending.
8. **Model fallback.** In an isolated smoke-test environment, use a primary model expected to return an eligible model-access error and configure an accessible fallback. Scan once and check the Lambda log for the answering model. Restore the original test configuration after the check.
9. **Session expiry.** With a draft in Count, expire or revoke the test session so Save receives an authorization error. Confirm the draft stays visible, the session message appears, and **Sign out** returns to the authenticator.
10. **Hosting URL.** Open the hosted URL in an incognito window. Verify the authenticator appears, sign in with a test account, and check both tabs. The normal URL should hide the demo and OCR test controls.
