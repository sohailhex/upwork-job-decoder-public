# Changelog

## 1.3.0

### New: sync between computer and phone
- The computer keeps the main copy. The phone syncs with it over your own Wi-Fi, with no cloud server.
- Turn it on in **AI keys & settings → Phone sync**, then type the address and pairing code on the phone.
- Synced: job history (with proposal edits), learning marks and your proposal profile. The newest change wins.
- **Not** synced: AI keys, GitHub token, theme and lesson language. Set these on each device.
- The data is encrypted with the pairing code (AES-256-GCM).
- The phone syncs when the app opens, when you return to it, shortly after changes and every 3 minutes while open. The computer app must be open.

### Phone keeps 30 days
- Jobs older than 30 days are removed from the phone, but only after the computer has them. Nothing is removed from an unpaired phone.
- Deleting a job on the phone removes only the phone copy. Deleting on the computer also removes it from the phone.

### Computer keeps everything
- The 300-job history limit is gone. Older jobs that had dropped off the list but are still on disk come back.
- New **Delete old data** card: delete jobs older than 1, 3, 6 or 12 months, or all, and clear learning marks.

### Android note
- Plain http is now switched on in the app, and used only for sync with a home-network address. All other requests still require https.

## 1.2.1

- Fixed: the Windows app from GitHub showed the default Electron icon instead of the app icon.

## 1.2.0 (26 December 2026)

For Windows desktop and Android.

### New: choose which AI to use
- An **AI to use** list sits above the **Analyze** button.
- It shows only keys that are saved, switched on and passed their test.
- **Auto** (the default) lets the app choose.
- A picked key is tried first, even if the Free/Paid mode would leave it out, so picking a paid key can cost money. The teacher and other AI features use it too.
- If the picked key cannot answer, another key that the mode allows takes over, and the app tells you.
- Changing a key, provider, model or server address clears the old test result. Test it again to see it in the list.

### Changed: proposals are written first
- The three proposals are now the first thing the AI writes, then keywords, job explanation and plan, lessons, and how AI helps.
- The **Proposals** tab opens first, and a message appears when they are ready.

### Fixed: slow AI and silent failures
- A slow reply is no longer treated as "no internet", which used to stop the whole analysis.
- Instead of waiting two minutes, the app gives up on a request after 45 to 100 seconds, depending on how long the answer is, and tries another AI or model. A key test waits 30 seconds.
- A seconds counter shows how long you have been waiting.
- A message appears when a step fails or the app switches to another AI.

### Tests
- New tests cover slow replies, the picked key, old test results and the new order.
