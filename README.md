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

### 🖥️ Modern Web Admin Dashboard (`npm run admin`)
- **Lenis Smooth Scroll**: Buttery-smooth, physics-based scrolling experience throughout the dashboard.
- **Lucian UX/UI & Pro Max Design**:
  - Dark / Light mode with circular clip-path reveal animation.
  - Interactive frosted glassmorphism cards, glowing stat widgets, and animated metric counters.
  - Live status indicators and toast notification system.
- **100% Real Live Data (No Mock/Dummy Data)**:
  - Fetches real account metrics: available points, lifetime points, daily streak, PC & mobile search progress (`90/90`, `60/60`).
  - Auto-retrieves redeemed vouchers (e.g., Tango Card / Jollibee / Grab vouchers) with real gift codes, pin codes, and order statuses.
  - One-click status management (Mark as Used / Unused / Processing).
- **Live Bot Runner & Realtime SSE Telemetry**:
  - Start, Stop, and Restart the autofarm process with one click from the UI.
  - Regenerate browser sessions directly from the panel.
  - Live console streaming process logs, worker states, and step-by-step progress via Server-Sent Events (SSE).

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

*On Linux, install Chromium system dependencies:*
```bash
npx patchright install --with-deps chromium
```

### 3. Configuration

Copy the example configuration files:
```bash
# Windows PowerShell
Copy-Item env.example .env
Copy-Item config.example.json config.json

# Linux / macOS
cp env.example .env
cp config.example.json config.json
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
Open **[http://127.0.0.1:3020](http://127.0.0.1:3020)** in your browser.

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
