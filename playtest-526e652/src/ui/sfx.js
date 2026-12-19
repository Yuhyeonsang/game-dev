// 효과음: 파일 없이 WebAudio로 합성 (용량 0, 저작권 걱정 없음). 임시 사운드 — 정식 사운드가 정해지면 교체
// 브라우저 정책상 첫 터치 뒤에야 소리가 남 (unlock)
G.Sfx = {
  ctx: null, master: null, on: true, last: {},

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.35; this.master.connect(this.ctx.destination);
    const n = this.ctx.sampleRate; // 1초 백색 잡음 (포성·물보라용)
    this.noise = this.ctx.createBuffer(1, n, n);
    const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  },

  // 같은 소리가 한 프레임에 몰리면 시끄러우니 종류별 최소 간격
  ok(kind, gap) {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return false;
    const t = this.ctx.currentTime;
    if (this.last[kind] && t - this.last[kind] < gap) return false;
    this.last[kind] = t; return true;
  },

  tone(freq, dur, type, vol, slide, delay) {
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },

  hiss(dur, filt, freq, vol, delay) {
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = filt; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  },

  play(kind) {
    switch (kind) {
      case 'cannon': if (this.ok(kind, 0.08)) { this.hiss(0.35, 'lowpass', 500, 0.9); this.tone(90, 0.25, 'sine', 0.6, 0.5); } break;
      case 'cannonFar': if (this.ok(kind, 0.12)) this.hiss(0.3, 'lowpass', 350, 0.35); break;
      case 'hit': if (this.ok(kind, 0.06)) { this.hiss(0.15, 'bandpass', 900, 0.6); this.tone(160, 0.12, 'square', 0.15, 0.6); } break;
      case 'hurt': if (this.ok(kind, 0.1)) { this.hiss(0.25, 'lowpass', 300, 1); this.tone(70, 0.3, 'sawtooth', 0.25, 0.6); } break;
      case 'splash': if (this.ok(kind, 0.09)) this.hiss(0.25, 'highpass', 1800, 0.18); break;
      case 'sink': if (this.ok(kind, 0.15)) { this.hiss(0.8, 'lowpass', 400, 1); this.tone(120, 0.7, 'sawtooth', 0.2, 0.3); this.coin(0.25); } break;
      case 'coin': if (this.ok(kind, 0.25)) this.coin(0); break;
      case 'horn': if (this.ok(kind, 1)) { this.tone(147, 0.9, 'sawtooth', 0.12, 1); this.tone(220, 0.9, 'triangle', 0.1, 1, 0.05); } break;
      case 'wind': if (this.ok(kind, 1)) this.hiss(1.2, 'bandpass', 700, 0.25); break;
      case 'up': if (this.ok(kind, 0.1)) [660, 880, 1320].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.12, 1, i * 0.06)); break;
      case 'chime': if (this.ok(kind, 1)) [1175, 1568].forEach((f, i) => this.tone(f, 0.35, 'sine', 0.06, 1, i * 0.12)); break; // 떠다니는 화물 등장 (작게)
      case 'tap': if (this.ok(kind, 0.04)) this.tone(660, 0.05, 'triangle', 0.08); break;
      case 'win': if (this.ok(kind, 0)) [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.18, 1, i * 0.11)); break;
      case 'lose': if (this.ok(kind, 0)) [330, 262, 196].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.15, 1, i * 0.16)); break;
    }
  },
  // 바다 배경음: 잔잔한 파도(잡음을 낮은 음으로 거르고 천천히 출렁) + 가끔 갈매기. 효과음 끄면 같이 꺼짐
  amb(dt, exp) {
    const want = this.on && this.ctx && this.ctx.state === 'running';
    if (!want) { if (this.ambSrc) { try { this.ambSrc.stop(); this.ambLfo.stop(); } catch (e) { /* 무시 */ } this.ambSrc = null; } return; }
    const c = this.ctx;
    if (!this.ambSrc) {
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
      src.buffer = this.noise; src.loop = true; f.type = 'lowpass'; f.frequency.value = 420;
      g.gain.value = 0.07; lfo.frequency.value = 0.13; lg.gain.value = 0.05; lfo.connect(lg); lg.connect(g.gain);
      src.connect(f); f.connect(g); g.connect(this.master); src.start(); lfo.start();
      this.ambSrc = src; this.ambLfo = lfo; this.ambGain = g; this.gullT = 6;
    }
    this.ambGain.gain.setTargetAtTime(exp ? 0.04 : 0.07, c.currentTime, 0.5); // 원정 중엔 조금 작게
    if (!exp && (this.gullT -= dt) <= 0) { // 갈매기: 높은 음이 짧게 미끄러지는 울음 두세 번
      this.gullT = 14 + Math.random() * 18;
      const n = 2 + (Math.random() * 2 | 0), f0 = 1500 + Math.random() * 500;
      for (let i = 0; i < n; i++) this.tone(f0, 0.18, 'sine', 0.035, 0.62, i * 0.22);
    }
  },
  coin(delay) { this.tone(1320, 0.08, 'square', 0.06, 1, delay); this.tone(1760, 0.14, 'square', 0.06, 1, delay + 0.07); },

  // 원정 효과(X.fx) 중 새로 생긴 것만 소리로
  expFx(X) {
    for (const f of X.fx) {
      if (f._snd) continue; f._snd = 1;
      if (f.type === 'muzzle') this.play(f.enemy ? 'cannonFar' : 'cannon');
      else if (f.type === 'splash') this.play(f.hit ? 'hit' : f.rock ? 'hit' : 'splash');
      else if (f.type === 'sink') this.play('sink');
      else if (f.type === 'pickup') this.play('coin');
      else if (f.type === 'banner') this.play(f.horn ? 'horn' : 'wind');
    }
  },
};
