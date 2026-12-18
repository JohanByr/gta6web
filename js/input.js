// e.code désigne la position physique : KeyW/A/S/D = ZQSD sur un clavier AZERTY
const KEYS = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  interact: ['KeyE'], run: ['ShiftLeft', 'ShiftRight'], car: ['KeyF'], horn: ['KeyH'], drift: ['Space'], pause: ['Escape'], map: ['KeyM', 'Tab'],
  weapon: ['KeyG'], w1: ['Digit1'], w2: ['Digit2'], w3: ['Digit3'], w4: ['Digit4'],
};
const PAD = { interact: 0, drift: 1, horn: 2, car: 3, weapon: 4, run: 5, pause: 9, map: 8, up: 12, down: 13, left: 14, right: 15 };

export class InputManager {
  constructor() {
    this.codes = new Set(); this.held = {}; this.previous = {}; this.axis = { x: 0, y: 0 };
    addEventListener('keydown', e => {
      if (Object.values(KEYS).some(list => list.includes(e.code))) e.preventDefault();
      this.codes.add(e.code);
    });
    addEventListener('keyup', e => this.codes.delete(e.code));
    addEventListener('blur', () => this.codes.clear());
  }
  // À appeler une fois par image, avant la logique de jeu
  update() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
    this.pad = pad; this.previous = this.held; this.held = {};
    for (const [action, codes] of Object.entries(KEYS)) {
      this.held[action] = codes.some(c => this.codes.has(c)) || !!pad?.buttons[PAD[action]]?.pressed;
    }
    const dead = v => (Math.abs(v) > 0.18 ? v : 0);
    const clamp = v => Math.max(-1, Math.min(1, v));
    this.axis.x = clamp(this.held.right - this.held.left + dead(pad?.axes[0] ?? 0));
    this.axis.y = clamp(this.held.up - this.held.down - dead(pad?.axes[1] ?? 0));
    this.look = { x: dead(pad?.axes[2] ?? 0), y: dead(pad?.axes[3] ?? 0) }; // stick droit : caméra
  }
  pressed(action) { return !!this.held[action] && !this.previous[action]; }
  // Vibration de la manette (ignorée si non supportée)
  rumble(strength = 0.5, ms = 150) {
    this.pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.7 }).catch(() => {});
  }
}
