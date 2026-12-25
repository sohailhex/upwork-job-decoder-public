# Upwork Job Decoder — Complete Guide

**Version 1.1.0 · Windows 10/11 (64-bit)**

Upwork Job Decoder is a desktop app for learning. You paste an Upwork job post, press **Analyze**, and it teaches you every tool, language and term in the post, explains what the client wants, how to deliver the job, and how a free AI (such as Gemini) can help. Every keyword carries a small **trend icon** linked to your **GitHub Trending skills (SkillScope)** app.

---

## 1. Install and first start

1. Unzip `UpworkJobDecoder-Setup.zip` and double-click `UpworkJobDecoder-Setup-1.1.0.exe`.
2. Windows SmartScreen may say "Windows protected your PC" because the installer is not code-signed (signing certificates cost money). Click **More info → Run anyway**.
3. Click Next, choose a folder (default is fine; no administrator rights needed), Install, Finish. A desktop icon and a Start-menu entry are created.
4. Open **AI keys & settings**, add a free Gemini key (section 3), press **Test**.
5. Go to **Analyze**, press **Try an example**, then **Analyze**.

To remove the app: Windows Settings → Apps → *Upwork Job Decoder* → Uninstall. You are asked whether to keep your history and keys.

## 2. The screens

| Screen | What it does |
|---|---|
| **Analyze** | Paste a job, choose the language of the lessons (Simple English, English, Roman Urdu, Urdu), press Analyze. |
| **History** | Every analysed job is saved. Opening one is instant and uses no AI. |
| **My learning list** | All skills from all your jobs. Mark each *Not started / Learning / Learned*. Trend icons are shown here too. |
| **AI keys & settings** | Free and paid AI keys, GitHub token, SkillScope link, language, theme. |
| **Guide** | Short in-app help. |

### 2.1 What Analyze produces

The analysis runs in four stages (shown as a progress bar). Results appear as soon as each stage finishes.

1. **Keywords.** Every tool, language and concept in the post. A built-in catalogue of about 110 skills finds the obvious ones instantly with no AI; the AI adds new ones (for example, in "AI automation with n8n", it adds **n8n** as its own keyword).
2. **Lessons.** For each keyword: what it is in plain words, an everyday analogy, its role in this job, how to build or use it, a tiny code example, time to learn, common beginner mistakes and tutorial search links.
3. **The job and the plan.** What the client really wants, deliverables, budget and timeline, difficulty (1–5), a time estimate, red flags, questions to ask the client, proposal tips — then a phase-by-phase plan with testing and delivery checklists and risks.
4. **How AI helps.** How Gemini or another AI would approach this job step by step, which tasks to hand to it (with copy-ready prompts), a human-AI workflow, what you must check yourself, and free-tier tips.

![Analysis with a lesson open](img/05-lesson-open.png)

Other buttons: **Study sheet (.md)** saves everything as a Markdown file; **Re-analyze** asks the AI again; **Stop** cancels (finished parts are kept).

### 2.2 Trend icons and the detail panel

Each keyword has a small icon: **↗ Hot**, **↗ Rising**, **→ Stable**, **↘ Falling** or **· Small**, with the percentage change. Click it to open a panel *inside the app*:

* **Overview** — big verdict, 12-month chart, links to GitHub search, Upwork jobs and YouTube tutorials, and a button that opens SkillScope.
* **Top projects**, **New & hot**, **Learn from** (tutorials, courses, examples, awesome-lists).
* **Project viewer** — click any project to read its README, browse its files (sorted *Start here → Setup → Main code → Tests → Docs*, with junk hidden), open any file, and press **Explain simply (AI)** for a plain-language explanation and a reading order. This makes GitHub easy for learning.

![Trend panel](img/06-drawer-overview.png)
![Project viewer with plain-language explanation](img/09-repo-explained.png)

**How the trend is calculated.** The app counts new GitHub repositories mentioning the skill in three 60-day windows and divides by all new repositories in the same windows (so GitHub's own growth does not distort it). Verdict: *Hot* ≈ +40–50 % or more, *Rising* ≥ +12 %, *Falling* ≤ −12 %, *Small* below 30 projects, otherwise *Stable*.

**Link with SkillScope.** The app reads your SkillScope's saved history (`%APPDATA%\SkillScope\config.json` → your data folder → *Trend history*, *Job market*, *Upwork data*). For the 46 skills SkillScope tracks, the icon appears instantly and uses the same maths and the same numbers as SkillScope, plus Hacker News hiring signals and your Upwork captures when available. For other skills the app asks GitHub live (about 10 searches a minute without a token, faster with a free token) and caches the result on disk. It **never modifies** SkillScope. **Open SkillScope** launches it from `%LOCALAPPDATA%\Programs\SkillScope`.

## New in 1.1.0

### Three proposals for every job
1. Once: **AI keys & settings → My profile for proposals**. Write only true facts; the AI is told not to invent experience.
2. Analyze a job and open the **Proposals** tab: *Short and direct*, *Problem solver*, *Friendly with a question*.
3. Check words ("Start your proposal with the word Staging") are detected, placed where asked, and shown in bold. **Use this one (copy)** copies plain text, so no `**` symbols reach the client. **Copy with bold letters** uses Unicode bold characters; a client's filter or search may not recognise them.
4. **Edit** to change the text, and replace anything in [square brackets]. Older jobs in History have a **Write 3 proposals** button.

![Proposals](img/21-proposal-chosen.png)

### Select text to learn
Select 2–600 characters in the job post or results, press **Yes, teach me**, and a new window explains it (meaning, steps, example, real-life example, mistakes, self-check). Ask follow-up questions there. The selected text and nearby text are sent to your AI provider.

![Popup](img/22-popup.png)
![Teacher](img/23-teacher.png)

### Best AI for each task
| Task | Tried first |
|---|---|
| Keywords | Groq, Gemini Flash-Lite (saves stronger quotas) |
| Lessons | Gemini Flash |
| Job explanation and plan | Claude (if you have a paid key), Gemini 4 Hydrogen / Flash, Nemotron 3 Ultra |
| Proposals | Claude, Gemini, Cohere Command |
| Teacher | Gemini Flash, Groq |

Your Free / Paid mode still comes first, and the next model takes over if one fails or runs out. Urdu and Roman Urdu prefer Gemini. Turn it off under **AI keys** to use your own key order. A key with a fixed model name always puts that model first.

New providers: **NVIDIA NIM**, **Cloudflare Workers AI** (needs token and Account ID) and **Cohere** (trial key). **Cerebras** is no longer free; change an existing Cerebras key to *Paid*. The order of an analysis is now keywords, job and plan, proposals, lessons, AI help.

## 3. AI keys (free and paid)

Open **AI keys & settings → + Add a key**. Choose a provider, mark the key **Free** or **Paid**, paste the key, press **Save & test**.

| Provider | Tier | Where to get a key |
|---|---|---|
| Google Gemini | Free tier | aistudio.google.com/apikey |
| Groq | Free tier | console.groq.com/keys |
| OpenRouter | Free models (`:free`) | openrouter.ai/keys |
| Cerebras | Paid (trial credit) | cloud.cerebras.ai |
| NVIDIA NIM | Free for evaluation | build.nvidia.com |
| Cloudflare Workers AI | Free daily allowance | dash.cloudflare.com |
| Cohere | Free trial key | dashboard.cohere.com |
| OpenAI | Paid | platform.openai.com/api-keys |
| Anthropic (Claude) | Paid | console.anthropic.com |
| DeepSeek | Paid | platform.deepseek.com |
| Custom | any OpenAI-compatible server | your server address |

**Mode** decides the order: *Free first* (default: paid keys are used only when every free key is used up), *Paid first*, *Free only*, *Paid only*. Use the arrows to reorder keys. Keys are encrypted with Windows (DPAPI), shown only as `AIza••••1234` and never sent anywhere except the provider you chose.

![Keys screen](img/03-settings-good-key.png)

### 3.1 The Gemini free-key problems that are fixed

Earlier apps often failed with Gemini free keys. This is what the app does differently:

| Problem | What the app does |
|---|---|
| **404 "model not found"** (Google retired `gemini-2.0-*`, restricted `2.5-*`, and renames models) | Never hard-codes one model. It asks Google (`ListModels`) which models your key may use, ranks them (Flash before Flash-Lite before Pro; stable before preview; newest first) and keeps the `gemini-flash-latest` alias as a safety net. A model that returns 404 is remembered as retired and skipped. |
| **Key pasted with spaces, quotes, `key=` or `Bearer`** | Cleaned automatically; zero-width characters are removed. |
| **Key leaking in URLs/logs** | Sent only in the `x-goog-api-key` header. |
| **429 "quota exceeded"** (two different things) | *Per-day limit* → that model is marked used-up until midnight US-Pacific (saved to disk) and the app moves on immediately instead of waiting. *Per-minute limit* → waits the delay Google asks for and retries. A clear message says when it resets. |
| **503 "model overloaded"** | Retries after 1.5 s and 4 s, then switches to the next model and rests the busy one for 5 minutes. |
| **Empty or cut-off answers** (thinking tokens eat the output budget) | Thinking is turned down (`thinkingLevel` low / `thinkingBudget` 0 as the model requires), the output budget is large, and a `MAX_TOKENS` cut triggers a retry with 3× the budget. If a model rejects the thinking setting, the app retries without it and remembers. |
| **Broken JSON in an answer** | Tolerant parser (code fences, trailing commas, truncated JSON repair); one polite re-ask; remaining stages still run. |
| **Several keys** | Tried in order; an invalid key is skipped (and reported), an exhausted key is skipped until it resets. Note: Google's free limits are per *project*, so a second Gemini key helps only if it is from a different Google project. A Groq key is an easy backup. |
| **Test button** | Tells the truth: *"Key works"*, *"valid but its free daily limit is used up (resets at …)"*, *"valid but Gemini is busy"*, or *"key not valid"* with the fix. |

If the AI runs out halfway, the app stops cleanly, keeps what it has, fills the keyword cards with one-line offline meanings, explains what happened in plain words and offers **Retry** for only the missing parts.

![Free limit used up](img/18-quota-used-up.png)

## 4. Privacy and safety

* The only thing sent to an AI provider is the job text you analyse (plus project README text when you press *Explain simply*).
* Job posts are treated as untrusted: instructions hidden inside a post cannot change the app's behaviour.
* Window security: context isolation, a strict Content-Security-Policy, no Node in the page, only `http(s)` links open in your browser.
* Everything is stored in `%APPDATA%\Upwork Job Decoder` (history, learning list, settings, encrypted keys, GitHub cache). **Open data folder** in Settings shows it.

## 5. How it is built (for developers)

* **Electron** (main process = logic, renderer = plain HTML/CSS/JS, no framework, so it starts fast and stays small). `src/main/preload.js` exposes a whitelist of actions.
* `src/core/*` — pure logic with no Electron dependency: skill catalogue and detection, prompts and normalisers, tolerant JSON, provider definitions, error classification, trend maths, SkillScope maths port.
* `src/main/ai.js` — the AI client (Gemini / OpenAI-compatible / Anthropic), `analyzer.js` — the staged pipeline, `github.js` — rate-limited GitHub client with disk cache, `skillscope.js` — read-only link, `store.js` — atomic JSON files and encrypted secrets, `api.js` — everything the screens can call.
* `src/renderer/*` — screens.

Run from source: install Node 20+, then `npm install`, `npm start`. Tests: `npm test` (58 automated tests). Build the Windows installer on Windows: `npm run dist` (electron-builder, NSIS). The supplied installer was built with `installer/installer.nsi` (see `installer/README.txt`).

## 6. What was tested

* **58 automated tests** (all pass): model ranking, key cleaning, error classification, every failure mode above against a simulated Gemini / Groq / OpenAI / Anthropic server, the full four-stage pipeline, quota-halfway-and-resume, broken JSON, prompt-injection framing, trend maths, SkillScope reading, the project viewer, secrets never leaving the main process.
* **33 click-through checks** in the real app window (Electron): bad key, exhausted key, good key, full analysis, lessons, trend icons and panel, project viewer and explain, every tab, learning list, History re-open without AI, light/dark theme, "limit used up" screen, no-key offline mode, keys never on disk in plain text, no console errors.
* **GitHub** calls (search counts, top/hot/learn lists) were verified against the real GitHub API.

**Not tested here:** the live Google/Groq/OpenAI servers could not be reached from the build environment, so key behaviour was verified against simulators that reproduce their real error messages. That is why the **Test** button exists — please press it with your real key once. If any provider answers in a way the app does not expect, the message shown tells you exactly what happened.

## 7. Troubleshooting

| Message | Meaning / fix |
|---|---|
| *Key not valid* | Copy the key again from the provider; no spaces needed (they are removed). |
| *Free limit used up for today* | Resets at the time shown. Add a Groq/OpenRouter key or a Gemini key from another Google project. |
| *Model busy* | Temporary; retried automatically. |
| Trend shows "No data" | GitHub rate limit; wait a minute or add a free GitHub token in Settings. |
| *SkillScope not found* | Install SkillScope, or use Settings → *Choose data folder…* and select your *SkillScope Data* folder. |
| Installer blocked by SmartScreen | More info → Run anyway (the installer is unsigned). |

## Android app

Install `UpworkJobDecoder-1.1.0.apk` on a phone with Android 8.0 or newer. It asks you to allow installing from your file manager or browser.
The phone app has its own keys and history; nothing syncs with the computer. Press and hold on text to learn about it. Build notes: `android/README.md`.
