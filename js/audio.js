class SurvivalAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playTone(freqStart, freqEnd, duration, type = 'triangle', vol = 0.09) {
    if (!this.enabled || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch (e) {}
  }

  chopWood() { this.playTone(190, 85, 0.09, 'square', 0.08); }
  mineStone() { this.playTone(340, 130, 0.08, 'triangle', 0.08); }
  breakBlock(isWood = false) {
    if (isWood) this.playTone(150, 55, 0.16, 'sawtooth', 0.11);
    else this.playTone(260, 70, 0.15, 'square', 0.1);
  }
  placeBlock() { this.playTone(140, 230, 0.07, 'triangle', 0.08); }
  craftItem() {
    if (!this.enabled || !this.ctx) return;
    [523.25, 659.25, 783.99].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, f * 1.05, 0.12, 'triangle', 0.1), idx * 55);
    });
  }
  jump() { this.playTone(180, 390, 0.11, 'sine', 0.07); }
  hurt() { this.playTone(220, 75, 0.18, 'sawtooth', 0.12); }
}
