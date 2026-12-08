---
title: Getting Started with the AI Advisor
description: Beginner guide to installing, configuring, and running the HybridTurtle AI Advisor and Autopilot on Windows with Trading 212
ms.date: 2026-12-08
ms.topic: tutorial
keywords:
  - install
  - getting started
  - openrouter
  - autopilot
  - trading 212
estimated_reading_time: 12
---

> [!CAUTION]
> This software can place real orders in your Trading 212 account. It is experimental, comes with no warranty, and is not financial advice. Start in ADVISORY mode and only enable automatic trading once you have watched it behave for a while.

## What the app does today

HybridTurtle now runs as an AI investing advisor for a Trading 212 Stocks and Shares ISA. It reads your live holdings from Trading 212, checks prices and fundamentals from Yahoo Finance, and asks an AI model (through OpenRouter, or Ollama on your own PC) for plain-English advice inside strict rules.

The main screens are the four tabs in the top bar:

| Tab                | What you use it for                                                                  |
|--------------------|--------------------------------------------------------------------------------------|
| Advisor            | Chat with the analyst, run a 2-model Committee review, send Telegram briefings       |
| Portfolio & Sizing | Live holdings, protective stops, position-size calculator, Autopilot controls        |
| Decision Journal   | Record why you bought or sold, then review and run an AI "autopsy" later             |
| Settings           | AI provider and model, monthly AI spend cap, Telegram test, Autopilot rules          |

The gear icon (top right) opens the original system settings, where you connect Trading 212 and Telegram.

> [!NOTE]
> The original HybridTurtle breakout bot and its pages still exist but are hidden from the menu. Its scheduled tasks still run, but the bot is blocked from buying by the CAPITAL_PRESERVATION operating mode. Research in this repository found it lost money after Trading 212 FX fees and spreads.

## What you need

* A Windows 10 or 11 PC that is switched on at 15:30 and 20:15 on weekdays (for the Autopilot)
* Node.js 20 or 22 LTS, 64-bit, from <https://nodejs.org> (the installer checks this)
* A Trading 212 account with an API key and secret for your ISA (Trading 212 app: Settings, then API)
* An OpenRouter account and API key from <https://openrouter.ai/keys>, or Ollama installed locally if you want zero API cost
* Optional: a Telegram bot token from @BotFather and your chat ID from @userinfobot

## Install

1. Extract the project folder somewhere permanent, for example `C:\HybridTurtle`.
2. Double-click `install.bat`. It checks Node.js, creates a `.env` file with random secrets, installs packages, sets up the database, builds the dashboard, and adds a desktop shortcut.
3. Answer the questions it asks:
   * Nightly Telegram task: answer Y if you have your Telegram token and chat ID ready.
   * AI Portfolio Autopilot schedule: answer Y. It starts in ADVISORY mode, so it reviews and reports but never trades until you change the mode.
   * LEGACY Breakout Auto-Trading: answer N.
4. At the end, answer Y to launch the dashboard.

> [!TIP]
> If anything fails, open `install.log` in the same folder. Running `install.bat` again is safe: it keeps your existing `.env` and database.

## Start the dashboard

Double-click the "HybridTurtle Dashboard" shortcut on your desktop (or `start.bat`). Keep the black window open while you use the app. Your browser opens at <http://localhost:3005/advisor>.

If port 3005 is busy, `start.bat` picks the next free port between 3006 and 3015 and prints the address it chose. The chosen port is saved in `.dashboard-port` so the watchdog and health checks look in the right place.

Messages you can ignore during start-up:

* `Database is locked by another process` followed by `Schema is correct despite lock`: a scheduled job was using the database; start-up continues safely
* `Source changed since last build ... rebuilding`: the app is rebuilding after an update, which takes a few minutes

## First-time setup

### Connect Trading 212

1. Click the gear icon (top right).
2. In the broker section, set Environment to live, then paste your Trading 212 ISA API key and secret.
3. Save. The Portfolio & Sizing tab now shows your live holdings in pounds.

### Connect the AI

1. Open Settings in the top bar.
2. Choose OpenRouter (Cloud), paste your API key, and pick a model. The model list loads live from OpenRouter, newest first.
3. Pick a Committee Devil's Advocate model from a different family (for example, an OpenAI model if your main model is Google or Anthropic). The Autopilot uses it as a critic that can veto trades.
4. Set the monthly AI spend cap in pounds. When the cap is reached, AI calls and Autopilot runs stop until next month.
5. Click Save Settings.

To run privately at zero API cost, choose Ollama (Local) instead and enter the model tag you installed, for example `llama3.1:8b`. Local models are slower and less capable than the large cloud models.

### Connect Telegram

1. Click the gear icon and open the notifications section.
2. Enter your bot token and chat ID, then save.
3. In the Advisor Settings tab, click Send Test Telegram. You should receive a message within a few seconds.

## Daily use

* Ask the Advisor a question such as "Review my portfolio" or "Should I add to VWRP?". Answers include a scorecard and, when it suggests an action, a trade card.
* Trade cards need two clicks: Review and Execute on Trading 212, then Confirm. Nothing is sent to Trading 212 without the second click.
* Use Committee for important decisions. Two different models argue the bull and bear case before you decide.
* Raise protective stops from the Portfolio & Sizing tab. Stops can only move up, never down.
* Log decisions in the Decision Journal and revisit them. The autopsy button asks the AI what you got right and wrong.

## The Autopilot

The Autopilot runs on weekdays at 15:30 and 20:15. Each run reads your live account, asks the AI for a review, and then acts according to the mode you chose in Settings or on the Portfolio tab:

| Mode           | What it may do                                                               |
|----------------|------------------------------------------------------------------------------|
| ADVISORY       | Review and send a summary only. No orders.                                   |
| STOPS_ONLY     | Place or raise protective stops. No buys or sells.                           |
| FULL_AUTOPILOT | Buy, sell, and manage stops within your rules and the safety rails below.    |

Use Dry Run (Simulate) to see what a cycle would do without sending any orders. The Advisor tab shows the current mode in the Execution Guard card.

### Safety rails that always apply

These are enforced by the server, not by the AI, so the model cannot talk its way past them:

* No orders when live Trading 212 data cannot be read
* Only one Autopilot run at a time
* Daily caps on order count and buy spending, counted over a rolling 24 hours
* Buys only while the exchange is open (London 08:05 to 16:25 UK time, US 09:35 to 15:55 New York time)
* No buy that risks more than 2% of the account or spends more than the free cash
* Tactical buys must come with a protective stop, and any stop must sit at least 1.5% below the price (long-term CORE holdings such as global ETFs may be held without a stop)
* Stops can only be raised
* No new buys when the market regime is bearish (if that rule is on)
* The critic model can veto any trade (if critic approval is on)
* Runs stop when the monthly AI spend cap is reached
* A failed sell restores the original stop and sends a critical alert

Each run is written to `advisor-autopilot.log` in the project folder and to the run history on the Portfolio tab.

## Telegram messages you will receive

* An Autopilot summary after each run that does something. Runs with nothing to do before 19:00 UK time stay quiet.
* An alert for every order the advisor places
* Evening or weekly briefings when you press those buttons on the Advisor tab
* Legacy system messages: hourly status, UK and US pre-market briefings, Monday briefing, Sunday digest, and the daily heartbeat

## Costs

OpenRouter charges per request. A typical month of Autopilot runs plus some chat costs well under £1 with mid-priced models. The Advisor tab shows the running monthly total against your cap. Trading 212 charges a 0.15% FX fee on non-GBP trades, so the advisor favours GBP-listed ETFs for core holdings.

## Troubleshooting

| Problem                                         | What to do                                                                                                       |
|-------------------------------------------------|------------------------------------------------------------------------------------------------------------------|
| Browser does not open                           | Open <http://localhost:3005/advisor> yourself, or the port printed in the black window                            |
| `EADDRINUSE` (address already in use)          | An old copy is running. Close other black HybridTurtle windows, or restart the PC                                 |
| `Type errors found` during start-up             | A source file was edited and has an error. Run `update.bat` after fetching a fixed version                        |
| Advisor says no API key                         | Add your OpenRouter key in Advisor Settings, or switch the provider to Ollama                                     |
| Portfolio is empty                              | Check the Trading 212 key under the gear icon. Trading 212 rate limits can delay data by up to a minute           |
| No Telegram messages                            | Use Send Test Telegram. If it fails, re-check the bot token and chat ID under the gear icon                       |
| Autopilot did not run                           | Open Task Scheduler and look for `HybridTurtle-AdvisorAutopilot-Midday` and `-Evening`, then check the log file   |

To register the Autopilot schedule after installation, open PowerShell in the project folder and run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\register-advisor-autopilot-task.ps1
```

To run one Autopilot cycle by hand:

```powershell
npm run advisor:autopilot
```

## Updating

Close the dashboard window, fetch the new version, then double-click `update.bat`. It stops the running dashboard, updates packages, applies database changes, and rebuilds.

## Further reading

* [README.md](README.md) for the project overview
* [docs/WORK_LOG.md](docs/WORK_LOG.md) for the history of changes and decisions
* [BEGINNER-GUIDE.md](BEGINNER-GUIDE.md) and [DASHBOARD-GUIDE.md](DASHBOARD-GUIDE.md) describe the legacy breakout system
