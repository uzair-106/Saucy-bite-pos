// Web Audio API synthesized soft notification chime
// Works in all modern browsers without external audio assets and handles browser autoplay policies

let audioCtx = null;
let hasUserGesture = false;

function isUserActivated() {
  return typeof navigator === 'undefined' || !navigator.userActivation || navigator.userActivation.isActive;
}

function getAudioContext() {
  if (!hasUserGesture) return null;
  if (!audioCtx) {
    if (!isUserActivated()) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended' && isUserActivated()) {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

// Unlock audio on first user gesture
if (typeof window !== 'undefined') {
  const unlock = () => {
    if (!isUserActivated()) return;
    hasUserGesture = true;
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    window.removeEventListener('click', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('click', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

/**
 * Plays a subtle, professional bell chime.
 * Uses a dual-tone harmonic (587.33 Hz - D5, and 880 Hz - A5) with gentle exponential decay.
 */
export function playNotificationChime() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // Master gain for chime volume (subtle and soft)
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.18, now);
    masterGain.connect(ctx.destination);

    // Primary tone: D5 (587.33 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    osc1.frequency.exponentialRampToValueAtTime(584, now + 0.8);
    gain1.gain.setValueAtTime(1, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    osc1.connect(gain1);
    gain1.connect(masterGain);

    // Secondary harmonic: A5 (880 Hz) for bell shimmer
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.03);
    gain2.gain.setValueAtTime(0.65, now + 0.03);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc2.connect(gain2);
    gain2.connect(masterGain);

    // Start & Stop
    osc1.start(now);
    osc1.stop(now + 0.9);
    osc2.start(now + 0.03);
    osc2.stop(now + 0.8);
  } catch (err) {
    console.warn('Audio chime playback error:', err);
  }
}
