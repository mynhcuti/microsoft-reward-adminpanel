# Microsoft Rewards Autofarm & Modern Admin Dashboard

[![License](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D24-green.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/typescript-6.x-blue.svg)](https://www.typescriptlang.org/)
[![Upstream](https://img.shields.io/badge/upstream-TheNetsky%2FMicrosoft--Rewards--Script-orange.svg)](https://github.com/thenetsky/microsoft-rewards-script)

A modern, full-featured Microsoft Rewards automation bot and real-time Web Admin Management Dashboard.

> [!NOTE]
> **Attribution & Credits**: This project is built and enhanced upon the open-source automation engine created by [TheNetsky/Microsoft-Rewards-Script](https://github.com/thenetsky/microsoft-rewards-script). All credit for the foundational rewards automation logic, browser reverse-engineering, and session handling goes to the original author **TheNetsky**.

---

## ✨ Features & Enhancements

### 🖥️ Rewards OS v6 · Sakura Edition

Run `npm run build` and `npm run admin` with Node.js 24 or newer. Open [Admin](http://127.0.0.1:3020) and sign in with the Admin token. See the [Vietnamese dashboard guide](docs/sakura.md) and [operations guide](docs/admin-operations.md).

- Arrange the overview, switch among four themes, and use Vietnamese or English.
- Review accounts, session readiness, voucher expiry, and source-specific point totals.
- Follow active runs via SSE with a live terminal, event inspector and compact monitor.
- Filter recorded activity, export CSV, Excel or PDF, and review notifications.
- Manage local preferences, Admin sessions, configured notification channels and backups.
- Set `ADMIN_CLASSIC=true` before starting Admin to use the earlier interface.

### 🤖 Core Automation Engine (v5)

- **Comprehensive Activity Coverage**:
    - Daily Set, more promotions, punch cards, and bonus point claims.
    - Desktop & Mobile searches with natural human typing speed, random delays, and GhostCursor emulation.
    - Read to Earn, Daily Check-In, Explore on Bing, and background Edge platform browsing.
    - Streak protection verification and point reporting.
- **Session & Multi-Account Support**:
    - Persistent SQLite session store (`sessions/sessions.db`) preventing frequent re-logins.
    - Unlimited account rotations with individual proxy and credential settings.
    - Discord, Telegram, and ntfy notification integrations.

---

## 🚀 Quick Start

### 1. Prerequisites

- **Node.js**: `v24.x` or higher
- **npm**: `v10.x` or higher

### 2. Installation

Clone this repository and install dependencies:

```bash
git clone https://github.com/mimictevcl/microsoft-reward-autofarm.git
cd microsoft-reward-autofarm

# Install dependencies and browser binaries
npm ci
npm run install:browser
npm run build
```

_On Linux, install Chromium system dependencies:_

```bash
npx patchright install --with-deps chromium
```

### 3. Configuration

Copy the example configuration files:

```bash
# Windows PowerShell
Copy-Item env.example .env
npm run setup:config

# Linux / macOS
cp env.example .env
npm run setup:config
```

Edit `.env` to configure your Microsoft accounts:

```env
ACCOUNT_1_EMAIL=your_email@outlook.com
ACCOUNT_1_PASSWORD=your_password

# For passwordless accounts or multi-account setups, add:
# ACCOUNT_2_EMAIL=another_account@outlook.com
# ACCOUNT_2_PASSWORD=...
```

---

## 🎮 Running the Project

### Option A: Modern Web Admin Dashboard (Recommended)

Launch the web interface to view real stats, track vouchers, and run the bot with live logs:

```bash
npm run admin
```

Open **[http://127.0.0.1:3020](http://127.0.0.1:3020)**. Sign in with ADMIN_TOKEN or the local secret generated in `config/admin-token` on the first launch. Keep this file private.

- Use `npm run admin:api` to run Admin and Control API in one process. Stop older servers first. The API uses a separate API_TOKEN.
- Use `ADMIN_READ_ONLY=true` to disable Admin writes, code reveal and synchronization. Startup synchronization is off by default.
- Run `npm run backup` while idle to take a private backup. Run `npm run check` and `npm run test:ui` for offline verification with test fixtures.
- See [upgrade and recovery instructions](docs/admin-operations.md) for the Admin-only Docker configuration, limitations and rollback.

### Option B: Direct CLI Execution

Run the automated farm script directly in the terminal:

```bash
npm start
```

### Option C: Manual Login / Session Setup

If an account requires 2FA or initial manual verification:

```bash
npm run manual-login -- your_email@outlook.com --platform both
```

---

## 🐳 Docker Deployment

You can deploy the autofarm containerized with Docker Compose:

```bash
docker compose up -d --build
docker compose logs -f
```

Persistent data will be stored in `./config` and `./sessions`.

---

## 📜 Upstream & Acknowledgements

This project is a fork / custom enhancement of:

- **Upstream Repository**: [https://github.com/thenetsky/microsoft-rewards-script](https://github.com/thenetsky/microsoft-rewards-script)
- **Original Author**: [TheNetsky](https://github.com/TheNetsky)
- **License**: GNU General Public License v3.0 ([GPL-3.0](LICENSE))

We express our gratitude to **TheNetsky** and all contributors of the original repository for creating such an extensive Microsoft Rewards automation engine.

---

## ⚖️ Disclaimer

This project is intended for educational and personal research purposes only. Automation of Microsoft Rewards accounts may violate Microsoft's Terms of Service. Use at your own discretion and risk.
