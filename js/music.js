/* Background "Jingle Bells" for the donor page.
   The 1857 tune is public domain; it is played with the Web Audio API
   (bells + bass + sleigh-bell shaker), so no audio file is needed.
   Browsers only allow sound after the visitor taps, clicks or presses a key,
   so the music starts on the first interaction. The bell button turns it
   on/off and the choice is remembered on this device. */
(function () {
  "use strict";
  const AC = window.AudioContext || window.webkitAudioContext;
  const btn = document.getElementById("musicBtn");
  const hint = document.getElementById("musicHint");
  if (!btn) return;
  if (!AC) {
    btn.hidden = true;
    if (hint) hint.hidden = true;
    return;
  }

  const KEY = "ra-music";
  let wanted = true;
  try {
    wanted = localStorage.getItem(KEY) !== "off";
  } catch (e) {}

  /* ---------- the song ---------- */
  const BEAT = 0.46; // seconds per quarter note (~130 bpm)
  const VOLUME = 0.32;
  const HZ = { C3: 130.81, D3: 146.83, F3: 174.61, G3: 196.0, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99 };
  const LINE_A = [["E5", 1], ["E5", 1], ["E5", 2], ["E5", 1], ["E5", 1], ["E5", 2], ["E5", 1], ["G5", 1], ["C5", 1.5], ["D5", 0.5], ["E5", 4]];
  const LINE_B = [["F5", 1], ["F5", 1], ["F5", 1.5], ["F5", 0.5], ["F5", 1], ["E5", 1], ["E5", 1], ["E5", 0.5], ["E5", 0.5]];
  const MELODY = [
    ...LINE_A,
    ...LINE_B, ["E5", 1], ["D5", 1], ["D5", 1], ["E5", 1], ["D5", 2], ["G5", 2],
    ...LINE_A,
    ...LINE_B, ["G5", 1], ["G5", 1], ["F5", 1], ["D5", 1], ["C5", 4],
  ];
  const BASS = ["C3", "C3", "C3", "C3", "F3", "C3", "D3", "G3", "C3", "C3", "C3", "C3", "F3", "C3", "G3", "C3"]; // one per bar

  const events = [];
  let beats = 0;
  MELODY.forEach(([note, len]) => {
    events.push({ t: beats, kind: "bell", f: HZ[note], len });
    beats += len;
  });
  const LOOP_BEATS = beats; // 64 beats = 16 bars
  BASS.forEach((note, bar) => {
    events.push({ t: bar * 4, kind: "bass", f: HZ[note], len: 2 });
    events.push({ t: bar * 4 + 2, kind: "bass", f: HZ[note], len: 2 });
  });
  for (let b = 0; b < LOOP_BEATS; b += 0.5) events.push({ t: b, kind: "jingle", strong: b % 1 === 0 });
  events.sort((a, b) => a.t - b.t);

  /* ---------- sound ---------- */
  let ctx = null;
  let master = null;
  let noise = null;
  let timer = 0;
  let idx = 0;
  let loopStart = 0;
  let playing = false;

  function setup() {
    if (ctx) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  function envelope(gain, at, peak, decay) {
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  }

  function bell(f, at, len) {
    const decay = Math.max(0.55, len * BEAT + 0.35);
    const g = ctx.createGain();
    g.connect(master);
    envelope(g, at, 0.3, decay);
    [
      [1, "triangle", 1],
      [2, "sine", 0.3],
      [2.76, "sine", 0.1],
    ].forEach(([mult, type, vol]) => {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = type;
      o.frequency.value = f * mult;
      og.gain.value = vol;
      o.connect(og);
      og.connect(g);
      o.start(at);
      o.stop(at + decay + 0.05);
    });
  }

  function bass(f, at, len) {
    const decay = len * BEAT * 0.9;
    const g = ctx.createGain();
    g.connect(master);
    envelope(g, at, 0.22, decay);
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = f;
    o.connect(g);
    o.start(at);
    o.stop(at + decay + 0.05);
  }

  function jingle(at, strong) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    envelope(g, at, strong ? 0.09 : 0.045, 0.08);
    src.connect(hp);
    hp.connect(g);
    g.connect(master);
    src.start(at);
    src.stop(at + 0.12);
  }

  function schedule() {
    const horizon = ctx.currentTime + 0.3;
    for (;;) {
      if (idx >= events.length) {
        idx = 0;
        loopStart += LOOP_BEATS * BEAT;
      }
      const e = events[idx];
      const at = loopStart + e.t * BEAT;
      if (at > horizon) break;
      if (at >= ctx.currentTime - 0.02) {
        if (e.kind === "bell") bell(e.f, at, e.len);
        else if (e.kind === "bass") bass(e.f, at, e.len);
        else jingle(at, e.strong);
      }
      idx++;
    }
  }

  function begin() {
    idx = 0;
    loopStart = ctx.currentTime + 0.12;
    clearInterval(timer);
    timer = setInterval(schedule, 80);
    schedule();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(VOLUME, ctx.currentTime + 1.5);
  }

  function start() {
    setup();
    const go = () => {
      if (ctx.state !== "running") return;
      if (!playing) {
        playing = true;
        begin();
      }
      render();
    };
    const p = ctx.resume();
    if (p && p.then) p.then(go, () => {});
    else go();
  }

  function stop() {
    if (!ctx || !playing) {
      playing = false;
      render();
      return;
    }
    playing = false;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), now);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    setTimeout(() => {
      if (playing) return;
      clearInterval(timer);
      ctx.suspend();
    }, 420);
    render();
  }

  /* ---------- button ---------- */
  function render() {
    btn.classList.toggle("is-on", playing);
    btn.classList.toggle("is-waiting", wanted && !playing);
    btn.setAttribute("aria-pressed", String(playing));
    btn.setAttribute("aria-label", playing ? "Turn off Christmas music" : "Play Christmas music");
    btn.title = playing ? "Music on — tap to turn off" : "Play Jingle Bells";
    if (hint) hint.classList.toggle("show", wanted && !playing);
  }

  function remember(on) {
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch (e) {}
  }

  btn.addEventListener("click", () => {
    if (playing) {
      wanted = false;
      stop();
    } else {
      wanted = true;
      start();
    }
    remember(wanted);
  });

  // start on the visitor's first tap / click / key press anywhere on the page
  const FIRST = ["click", "touchend", "keydown"];
  function onFirst(e) {
    if (btn.contains(e.target)) return; // the button handles itself
    if (wanted && !playing) start();
    if (playing || !wanted) FIRST.forEach((t) => document.removeEventListener(t, onFirst, true));
  }
  FIRST.forEach((t) => document.addEventListener(t, onFirst, true));

  // pause while the tab is in the background
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) {
      if (playing) {
        clearInterval(timer);
        ctx.suspend();
      }
    } else if (playing) {
      ctx.resume().then(begin, () => {});
    }
  });

  render();
})();
