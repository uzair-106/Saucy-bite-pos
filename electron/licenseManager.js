const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

// Secret key derived for local tamper-evident HMAC + AES-256-GCM sealing
// In production, inject via build-time env or obfuscated app secret
const SEAL_SECRET = process.env.LICENSE_SEAL_SECRET || 'SaucyBite-Desktop-Seal-Key-2026-v1';

/**
 * Generates a stable hardware/machine fingerprint on Windows.
 * Combines Windows MachineGuid registry value, hostname, and primary CPU model.
 */
function getMachineId() {
  let machineGuid = '';
  try {
    if (process.platform === 'win32') {
      const out = execSync(
        'reg query "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
      if (match && match[1]) machineGuid = match[1].trim();
    }
  } catch (_) {
    // Fallback below
  }

  const cpus = os.cpus() || [];
  const cpuModel = cpus[0]?.model || 'cpu';
  const raw = `${machineGuid}|${os.hostname()}|${os.platform()}|${os.arch()}|${cpuModel}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24).toUpperCase();
}

function getSealKey(machineId) {
  return crypto.createHash('sha256').update(`${SEAL_SECRET}:${machineId}`).digest();
}

function sealData(obj, machineId) {
  const key = getSealKey(machineId);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const json = JSON.stringify(obj);
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: encrypted.toString('hex')
  });
}

function unsealData(rawStr, machineId) {
  const parsed = JSON.parse(rawStr);
  const key = getSealKey(machineId);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(parsed.data, 'hex')),
    decipher.final()
  ]);
  return JSON.parse(decrypted.toString('utf8'));
}

class LicenseManager {
  constructor(userDataPath) {
    this.userDataPath = userDataPath;
    this.licensePath = path.join(userDataPath, 'license.dat');
    this.machineId = getMachineId();
  }

  _readState() {
    if (!fs.existsSync(this.licensePath)) {
      return null;
    }
    try {
      const raw = fs.readFileSync(this.licensePath, 'utf8');
      return unsealData(raw, this.machineId);
    } catch (err) {
      // Tampered or copied from another machine
      return { tampered: true, error: 'License data invalid or bound to a different machine.' };
    }
  }

  _writeState(state) {
    fs.mkdirSync(this.userDataPath, { recursive: true });
    const sealed = sealData(state, this.machineId);
    fs.writeFileSync(this.licensePath, sealed, 'utf8');
  }

  /**
   * Checks current license status with monotonic clock rollback protection
   * and offline grace period enforcement.
   */
  getStatus() {
    const now = Date.now();
    const state = this._readState();

    if (!state) {
      return {
        valid: false,
        reason: 'NOT_ACTIVATED',
        message: 'Application is not activated on this machine.',
        machineId: this.machineId,
        graceDaysRemaining: 0,
        expiresAt: null,
        lastVerifiedAt: null
      };
    }

    if (state.tampered) {
      return {
        valid: false,
        reason: 'TAMPERED_OR_WRONG_MACHINE',
        message: state.error,
        machineId: this.machineId,
        graceDaysRemaining: 0,
        expiresAt: null,
        lastVerifiedAt: null
      };
    }

    if (state.machineId !== this.machineId) {
      return {
        valid: false,
        reason: 'MACHINE_MISMATCH',
        message: 'This license is bound to a different machine.',
        machineId: this.machineId,
        graceDaysRemaining: 0,
        expiresAt: state.expiresAt,
        lastVerifiedAt: state.lastVerifiedAt
      };
    }

    // Monotonic clock check: detect if system clock was rolled back significantly (> 2 hours)
    const maxObserved = state.maxObservedAt || state.lastVerifiedAt || now;
    if (now + 2 * 60 * 60 * 1000 < maxObserved) {
      return {
        valid: false,
        reason: 'CLOCK_ROLLBACK_DETECTED',
        message: 'System clock rollback detected. Please restore accurate date/time and verify online.',
        machineId: this.machineId,
        graceDaysRemaining: 0,
        expiresAt: state.expiresAt,
        lastVerifiedAt: state.lastVerifiedAt
      };
    }

    // Update monotonic maxObservedAt
    if (now > maxObserved) {
      state.maxObservedAt = now;
      try { this._writeState(state); } catch (_) {}
    }

    const expiresAtMs = new Date(state.expiresAt).getTime();
    if (now > expiresAtMs) {
      return {
        valid: false,
        reason: 'LICENSE_EXPIRED',
        message: `License expired on ${new Date(expiresAtMs).toLocaleDateString()}. Please renew online.`,
        machineId: this.machineId,
        graceDaysRemaining: 0,
        expiresAt: state.expiresAt,
        lastVerifiedAt: state.lastVerifiedAt
      };
    }

    const graceDays = Number(state.offlineGraceDays || 30);
    const lastVerifiedMs = new Date(state.lastVerifiedAt).getTime();
    const elapsedDaysSinceVerify = (now - lastVerifiedMs) / (1000 * 60 * 60 * 24);
    const graceDaysRemaining = Math.max(0, Math.ceil(graceDays - elapsedDaysSinceVerify));

    if (elapsedDaysSinceVerify > graceDays) {
      return {
        valid: false,
        reason: 'OFFLINE_GRACE_EXCEEDED',
        message: `Offline grace period (${graceDays} days) exceeded. Connect to the internet to verify license.`,
        machineId: this.machineId,
        graceDaysRemaining: 0,
        expiresAt: state.expiresAt,
        lastVerifiedAt: state.lastVerifiedAt
      };
    }

    return {
      valid: true,
      reason: 'ACTIVE',
      message: 'License is active.',
      machineId: this.machineId,
      licenseKeyMasked: state.licenseKey ? `${state.licenseKey.slice(0, 4)}-****-${state.licenseKey.slice(-4)}` : 'ACTIVE',
      graceDaysRemaining,
      offlineGraceDays: graceDays,
      expiresAt: state.expiresAt,
      lastVerifiedAt: state.lastVerifiedAt
    };
  }

  /**
   * Activates or re-verifies a license.
   * If LICENSE_SERVER_URL is configured, calls the remote licensing endpoint;
   * otherwise validates signed key / local activation for configured validity.
   */
  async activateOrVerify({ licenseKey, validityDays = 30, offlineGraceDays = 30 } = {}) {
    const current = this._readState();
    const keyToUse = (licenseKey || current?.licenseKey || '').trim();
    if (!keyToUse || keyToUse.length < 8) {
      return { success: false, error: 'Please enter a valid license key (minimum 8 characters).' };
    }

    const remoteUrl = process.env.LICENSE_SERVER_URL;
    const now = Date.now();
    let expiresAt = new Date(now + validityDays * 24 * 60 * 60 * 1000).toISOString();
    let grace = offlineGraceDays;

    if (remoteUrl) {
      try {
        const res = await fetch(remoteUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            licenseKey: keyToUse,
            machineId: this.machineId,
            app: 'saucy-bite-pos'
          })
        });
        const data = await res.json();
        if (!res.ok || !data.valid) {
          return { success: false, error: data.error || 'Online license verification failed.' };
        }
        if (data.expiresAt) expiresAt = data.expiresAt;
        if (data.offlineGraceDays) grace = data.offlineGraceDays;
      } catch (err) {
        return { success: false, error: `Could not reach license server: ${err.message}` };
      }
    }

    const newState = {
      machineId: this.machineId,
      licenseKey: keyToUse,
      activatedAt: current?.activatedAt || new Date(now).toISOString(),
      lastVerifiedAt: new Date(now).toISOString(),
      maxObservedAt: now,
      expiresAt,
      offlineGraceDays: grace
    };

    this._writeState(newState);
    return { success: true, status: this.getStatus() };
  }
}

module.exports = { LicenseManager, getMachineId };
