export class AudioEngine {
  // À appeler depuis un clic (politique d'autoplay des navigateurs)
  init() {
    if (this.ctx) return this.ctx.resume();
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    this.engine = this.voice('sawtooth', 50);
    this.siren = this.voice('square', 700);
    this.radio = null;
  }
  voice(type, freq) {
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = type; osc.frequency.value = freq; gain.gain.value = 0;
    osc.connect(gain).connect(this.master); osc.start();
    return { osc, gain };
  }
  tone(freq, dur = 0.12, type = 'square', vol = 0.15, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const { osc, gain } = this.voice(type, freq);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.stop(t + dur);
  }
  setEngine(speed, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engine.osc.frequency.setTargetAtTime(45 + Math.abs(speed) * 3, t, 0.08);
    this.engine.gain.gain.setTargetAtTime(active ? 0.08 : 0, t, 0.1);
  }
  setSiren(distance) { // Infinity = aucune police
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.siren.osc.frequency.setTargetAtTime(Math.floor(t * 2) % 2 ? 950 : 650, t, 0.05);
    this.siren.gain.gain.setTargetAtTime(Math.max(0, 1 - distance / 90) * 0.07, t, 0.1);
  }
  horn() { this.tone(370, 0.4); this.tone(466, 0.4); }
  beep(ok) { this.tone(ok ? 880 : 160, 0.15); }
  crash() { [90, 63, 41].forEach(f => this.tone(f, 0.3, 'sawtooth', 0.3)); }
  shot() { this.tone(220, 0.08, 'square', 0.25); this.tone(70, 0.14, 'sawtooth', 0.3); }
  swing() { this.tone(300, 0.1, 'triangle', 0.18); }
  cash() { [988, 1319, 1760].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.25, i * 0.07)); }
  toggleRadio() {
    this.init();
    if (this.radio) { clearInterval(this.radio); this.radio = null; return false; }
    const bass = [55, 55, 43.65, 49];
    let step = 0;
    this.radio = setInterval(() => {
      const root = bass[Math.floor(step / 8) % 4];
      this.tone(root * (step % 2 ? 2 : 1), 0.2, 'sawtooth', 0.08);
      this.tone(root * [4, 6, 8, 6][step % 4], 0.14, 'triangle', 0.07);
      step++;
    }, 220);
    return true;
  }
}
