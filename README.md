# Upwork Job Decoder

Paste an Upwork job post and get simple lessons for every tool in it, three proposals, a delivery plan and GitHub trends.

## What's new in 1.3.0

- **Computer and phone stay in sync** over your own Wi-Fi. The computer holds the main copy.
- **The phone keeps the last 30 days**; older jobs are removed once the computer has them.
- **The computer keeps everything** until you delete it in **Delete old data**.

Details: [CHANGELOG.md](CHANGELOG.md)

## Screenshots

Captured from the app with sample data: the answers and some trend numbers are examples, not live results.

### Windows desktop

<table>
<tr><td align="center" width="50%"><img src="docs/screenshots/desktop-lesson.png" alt="A simple lesson for each keyword"><br><sub>A simple lesson for each keyword</sub></td><td align="center" width="50%"><img src="docs/screenshots/desktop-trend.png" alt="GitHub trend for a skill"><br><sub>GitHub trend for a skill</sub></td></tr>
<tr><td align="center" width="50%"><img src="docs/screenshots/desktop-plan.png" alt="Step-by-step plan for the job"><br><sub>Step-by-step plan for the job</sub></td><td align="center" width="50%"><img src="docs/screenshots/desktop-proposals.png" alt="Three proposal drafts"><br><sub>Three proposal drafts</sub></td></tr>
<tr><td align="center" width="50%"><img src="docs/screenshots/desktop-teacher.png" alt="Select any text and get it explained"><br><sub>Select any text and get it explained</sub></td><td align="center" width="50%"><img src="docs/screenshots/desktop-learning-list.png" alt="Track the skills you are learning"><br><sub>Track the skills you are learning</sub></td></tr>
</table>

### Android

<table>
<tr><td align="center" width="33%"><img src="docs/screenshots/android-start.png" alt="Paste a job" width="260"><br><sub>Paste a job</sub></td><td align="center" width="33%"><img src="docs/screenshots/android-results.png" alt="Results" width="260"><br><sub>Results</sub></td><td align="center" width="33%"><img src="docs/screenshots/android-lesson.png" alt="Lesson" width="260"><br><sub>Lesson</sub></td></tr>
<tr><td align="center" width="33%"><img src="docs/screenshots/android-trend.png" alt="Trend" width="260"><br><sub>Trend</sub></td><td align="center" width="33%"><img src="docs/screenshots/android-proposals.png" alt="Proposals" width="260"><br><sub>Proposals</sub></td><td align="center" width="33%"><img src="docs/screenshots/android-teacher.png" alt="Teacher" width="260"><br><sub>Teacher</sub></td></tr>
</table>

## How to use

1. **Get the app.** Open the **Actions** tab, click the latest successful run and download the Windows installer or the Android APK under **Artifacts**. You must be signed in to GitHub, and the files expire after about 90 days. You can also build it yourself (see [Build from source](#build-from-source)).
2. **Install it.**
   - Windows 10/11: unzip and run the `.exe`. The installer is not code-signed, so if SmartScreen appears, click **More info → Run anyway**.
   - Android 8.0 or newer: unzip and open the `.apk`, then allow installing from that app. If an older build will not update, uninstall it first (this deletes its saved history and keys).
3. **Add an AI key.** Open **AI keys & settings** (**AI keys** on Android), press **+ Add a key**, choose a provider, paste your key and press **Save & test**.
4. **Analyze a job.** Open **Analyze**, paste the whole Upwork job post (or press **Try an example**), choose the language and press **Analyze**.
5. **Learn.** Open each keyword for its lesson and click its trend icon for GitHub activity. The other tabs show what the client wants, how to complete the job, how AI helps, and three proposals.
6. **Write better proposals (optional).** Fill in **My profile for proposals** with true facts only. Check each proposal and replace anything in [square brackets] before sending.
7. **Keep track.** Mark skills as *Learning* or *Learned* in **My learning list**. Past jobs are in **History**.

## API keys

**You need one AI key for lessons, plans and proposals.** A free Google Gemini key is the easiest start. Without any key the app still finds known tools in the post and shows trends. No key is included in this project: use your own.

| Provider | Cost | Get a key |
|---|---|---|
| Google Gemini (recommended) | Free tier | https://aistudio.google.com/apikey |
| Groq (good backup) | Free tier | https://console.groq.com/keys |
| OpenRouter | Free models (names end in `:free`) | https://openrouter.ai/keys |
| NVIDIA NIM | Free for evaluation | https://build.nvidia.com/settings/api-keys |
| Cloudflare Workers AI | Free daily allowance; needs an API token and your Account ID | https://dash.cloudflare.com/profile/api-tokens |
| Cohere | Free trial key | https://dashboard.cohere.com/api-keys |
| OpenAI | Paid | https://platform.openai.com/api-keys |
| Anthropic (Claude) | Paid | https://console.anthropic.com/settings/keys |
| DeepSeek | Paid | https://platform.deepseek.com/api_keys |
| Cerebras | Paid after a trial credit | https://cloud.cerebras.ai/ |
| Custom | Any OpenAI-compatible service | Your service's address, model name and key |

Free limits and prices are set by each provider and can change.

**GitHub token (optional):** makes trend lookups faster. It needs no permissions. Create one at https://github.com/settings/tokens and paste it under **AI keys & settings**.

**Privacy:** keys are stored encrypted on your device and sent only to the provider they belong to. The job text you analyze is sent to your AI provider. Never put a key in the code or commit it to GitHub.

## Build from source

Install [Node.js](https://nodejs.org) 22, download or clone this repository, then run these in its folder.

- **Windows desktop:** `npm install`, then `npm start` (installer: `npm run dist`)
- **Android:** build on Linux; see [android/README.md](android/README.md)
- **Tests:** `npm test`

Full guide: [DOCUMENTATION.md](DOCUMENTATION.md)
