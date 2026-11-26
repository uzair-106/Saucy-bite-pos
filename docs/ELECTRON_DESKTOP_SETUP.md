# Saucy Bite POS & ERP — Windows Desktop Installation & Testing Guide

## 1. Which File to Run & Step-by-Step Order (End-User / Production Machine)

Run the two installers **in exact order**:

### Step 1 — Run Prerequisites Installer First
- **File to run:** `SaucyBite-Prerequisites-Setup.exe` (built from `installer/PrerequisitesSetup.iss`)
- **What it does automatically:**
  1. Installs **Local PostgreSQL 16** silently on `127.0.0.1:5432` (superpassword `postgres`) and starts the Windows service.
  2. Runs `installer/scripts/setup-postgres.ps1` to create the `saucy_bite` local database and apply `server/schema.sql` + `server/migrations/*.sql`.
  3. Writes `LOCAL_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/saucy_bite` and `DB_MODE=local` into `server/.env`, and **reuses your existing online `DATABASE_URL` from `server/.env` as `NEON_DATABASE_URL`** (never inventing a new cloud URL).
  4. Sets registry flag `HKLM\SOFTWARE\SaucyBitePOS\PrereqInstalled = 1`.
  - *(Note: Node.js and Electron are bundled inside the main app; do NOT install them separately.)*

### Step 2 — Run Main Desktop App Installer Second
- **File to run:** `SaucyBitePOS-Setup.exe` (built from `installer/SaucyBiteSetup.iss` or `dist-electron/SaucyBitePOS-Setup-1.0.0.exe`)
- **How to run:**
  1. Double-click `SaucyBitePOS-Setup.exe` (Run as Administrator).
  2. Enter the **Installer Authorization Password** (`SaucyBite@2026` by default — change in `installer/SaucyBiteSetup.iss` and `installer/installer.nsh` before release).
  3. The installer verifies `PrereqInstalled = 1` and locks the installation to the machine's `MachineGuid` hardware fingerprint.
  4. Launch **Saucy Bite POS** from the Desktop shortcut.

### Step 3 — Verify Launch
1. On first launch, enter your **License Key** on the activation screen (or verify online).
2. Log in and open **Settings → Developer**:
   - Confirm **Local PostgreSQL** shows `Connected` and **ACTIVE**.
   - Confirm **Neon PostgreSQL (`NEON_DATABASE_URL`)** shows your existing cloud URL (masked) and test connectivity.
   - Test **Sync Now**, schedule (`On Connect` / `Hourly` / `Daily` / `Weekly` / `Manual`), or **Pause / Unsync**.

---

## 2. Manual `.env` Configuration (Optional)

If you want to set or edit `LOCAL_DATABASE_URL` manually on your dev/local machine, open `server/.env` and ensure these lines exist alongside your existing `DATABASE_URL`:

```env
# Existing online Neon URL (already in your .env — reused for cloud sync)
DATABASE_URL=postgres://<your-existing-neon-user>:<pass>@<host>.neon.tech/<db>?sslmode=require

# Local PostgreSQL for offline-first desktop operation
DB_MODE=local
LOCAL_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/saucy_bite

# Optional explicit sync target (defaults to DATABASE_URL if omitted)
NEON_DATABASE_URL=postgres://<your-existing-neon-user>:<pass>@<host>.neon.tech/<db>?sslmode=require
```

You can also view/update/test both Local and Neon URLs anytime inside **Settings → Developer → Local & Neon PostgreSQL Connections** without restarting.

---

## 3. How to Run Electron Desktop for Testing (Like `npm run dev` for Web)

1. **Install root Electron dependencies once:**
   ```powershell
   npm install
   ```
2. **Initialize Local PostgreSQL DB + `.env` once (if testing locally against local Postgres):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File "installer\scripts\setup-postgres.ps1"
   ```
3. **Run Electron Desktop for testing (builds React client and launches Electron + Express):**
   ```powershell
   npm run dev:desktop
   ```
   - Or for **live Vite HMR + Electron**:
     - Terminal 1: `npm run dev` (starts Vite on `http://localhost:5173`)
     - Terminal 2:
       ```powershell
       $env:ELECTRON_START_URL="http://localhost:5173"; npm run electron:dev
       ```
4. **Build Production Windows `.exe`:**
   ```powershell
   npm run electron:build
   ```
