// Synthesised sound: muffled powder spray, soft whoomphs, a brush on paper. No audio files.
export function makeAudio() {
  let ctx = null, master, rideLP, rideGain, brushGain, noiseBuf;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < ch.length; i++) { // slightly pink so it is soft, not hissy
      const w = Math.random() * 2 - 1;
      last = last * 0.82 + w * 0.18;
      ch[i] = last * 2.2 + w * 0.15;
    }
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true; src.start();

    rideLP = ctx.createBiquadFilter(); rideLP.type = 'lowpass'; rideLP.frequency.value = 500; rideLP.Q.value = 0.4;
    rideGain = ctx.createGain(); rideGain.gain.value = 0;
    src.connect(rideLP); rideLP.connect(rideGain); rideGain.connect(master);

    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 0.6;
    brushGain = ctx.createGain(); brushGain.gain.value = 0;
    src.connect(bp); bp.connect(brushGain); brushGain.connect(master);

    const windLP = ctx.createBiquadFilter(); windLP.type = 'lowpass'; windLP.frequency.value = 220;
    const windGain = ctx.createGain(); windGain.gain.value = 0.05;
    src.connect(windLP); windLP.connect(windGain); windGain.connect(master);
  }

  function setRide(level, cutoff) {
    if (!ctx) return;
    rideGain.gain.setTargetAtTime(level, ctx.currentTime, 0.07);
    rideLP.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.07);
  }
  function setBrush(level) {
    if (!ctx) return;
    brushGain.gain.setTargetAtTime(level, ctx.currentTime, 0.04);
  }
  // strength 0..1
  function whoomph(strength) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = Math.max(0.15, Math.min(1, strength));
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.32);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.85 * s, t + 0.02);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(og); og.connect(master); o.start(t); o.stop(t + 0.6);

    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.5);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.9 * s, t + 0.03);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    n.connect(lp); lp.connect(ng); ng.connect(master);
    n.start(t, Math.random() * 2); n.stop(t + 0.75);
  }

  return { init, setRide, setBrush, whoomph };
}
