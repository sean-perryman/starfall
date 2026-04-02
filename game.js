(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("score");
  const buffsEl = document.getElementById("buffs");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayMsg = document.getElementById("overlay-msg");
  const startBtn = document.getElementById("start-btn");

  const W = canvas.width;
  const H = canvas.height;

  const BASE_SPEED = 320;
  const BOOST_SPEED = 540;
  const BOOST_DURATION = 5;
  const GUN_DURATION = 8;
  const SHOOT_INTERVAL = 0.16;
  const BULLET_SPEED = 520;

  const MUSIC_VOL = 0.2;
  const SFX_VOL = 0.32;
  const MUSIC_STEP = 0.168;
  const MELODY_HZ = [196, 246.94, 293.66, 349.23, 293.66, 261.63, 233.08, 196];
  const BASS_HZ = [98, 0, 98, 0, 87.31, 0, 82.41, 0];

  const musicBtn = document.getElementById("music-btn");

  /** @type {AudioContext | null} */
  let audioCtx = null;
  /** @type {GainNode | null} */
  let musicGainNode = null;
  /** @type {GainNode | null} */
  let sfxGainNode = null;
  let musicActive = false;
  let musicMuted = false;
  let nextMusicTime = 0;
  let musicStep = 0;

  const keys = new Set();
  let rafId = 0;
  let lastT = 0;
  let playing = false;

  let score = 0;
  let spawnAcc = 0;
  let difficulty = 1;
  let bgScroll = 0;

  let speedBoostT = 0;
  let gunT = 0;
  let shootCd = 0;

  const player = {
    x: (W - 56) / 2,
    y: H - 80,
    w: 56,
    h: 36,
    speed: BASE_SPEED,
  };

  /** @type {{ x: number; y: number; r: number; vy: number; kind: 'star' | 'rock' | 'boost' | 'gun' }[]} */
  let items = [];

  /** @type {{ x: number; y: number; vy: number; r: number }[]} */
  let bullets = [];

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function syncBuffHud() {
    const parts = [];
    if (speedBoostT > 0) parts.push(`Boost ${speedBoostT.toFixed(1)}s`);
    if (gunT > 0) parts.push(`Gun ${gunT.toFixed(1)}s`);
    buffsEl.textContent = parts.join(" · ");
  }

  function syncMusicButton() {
    musicBtn.textContent = musicMuted ? "Muted" : "Sound";
    musicBtn.setAttribute("aria-pressed", musicMuted ? "true" : "false");
  }

  function setMusicGainTarget(target, rampSec) {
    if (!audioCtx || !musicGainNode) return;
    const t = audioCtx.currentTime;
    musicGainNode.gain.cancelScheduledValues(t);
    musicGainNode.gain.setValueAtTime(musicGainNode.gain.value, t);
    musicGainNode.gain.linearRampToValueAtTime(target, t + rampSec);
  }

  function setSfxGainTarget(target, rampSec) {
    if (!audioCtx || !sfxGainNode) return;
    const t = audioCtx.currentTime;
    sfxGainNode.gain.cancelScheduledValues(t);
    sfxGainNode.gain.setValueAtTime(sfxGainNode.gain.value, t);
    sfxGainNode.gain.linearRampToValueAtTime(target, t + rampSec);
  }

  function sfxAllowed() {
    return Boolean(audioCtx && sfxGainNode && !musicMuted);
  }

  /** @param {number} t audioCtx.currentTime */
  function sfxEnvelope(g, t, peak, attack, decay) {
    const lo = 0.0008;
    const hi = Math.max(lo + 0.001, peak * SFX_VOL);
    g.gain.setValueAtTime(lo, t);
    g.gain.exponentialRampToValueAtTime(hi, t + attack);
    g.gain.exponentialRampToValueAtTime(lo, t + attack + decay);
  }

  function playSfxStar() {
    if (!sfxAllowed()) return;
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(523.25, t);
    o.frequency.exponentialRampToValueAtTime(987.77, t + 0.045);
    sfxEnvelope(g, t, 0.55, 0.012, 0.09);
    o.connect(g);
    g.connect(sfxGainNode);
    o.start(t);
    o.stop(t + 0.14);
  }

  function playSfxBoost() {
    if (!sfxAllowed()) return;
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(720, t + 0.11);
    sfxEnvelope(g, t, 0.45, 0.02, 0.12);
    o.connect(g);
    g.connect(sfxGainNode);
    o.start(t);
    o.stop(t + 0.2);
  }

  function playSfxGunPickup() {
    if (!sfxAllowed()) return;
    const t = audioCtx.currentTime;
    const freqs = [330, 440, 554.37];
    for (let i = 0; i < freqs.length; i++) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "square";
      o.frequency.setValueAtTime(freqs[i], t + i * 0.028);
      const start = t + i * 0.028;
      sfxEnvelope(g, start, 0.2, 0.008, 0.05);
      o.connect(g);
      g.connect(sfxGainNode);
      o.start(start);
      o.stop(start + 0.1);
    }
  }

  function playSfxShoot() {
    if (!sfxAllowed()) return;
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(1400, t);
    o.frequency.exponentialRampToValueAtTime(600, t + 0.05);
    sfxEnvelope(g, t, 0.22, 0.004, 0.04);
    o.connect(g);
    g.connect(sfxGainNode);
    o.start(t);
    o.stop(t + 0.08);
  }

  function playSfxRockBreak() {
    if (!sfxAllowed()) return;
    const t = audioCtx.currentTime;
    const low = audioCtx.createOscillator();
    const g1 = audioCtx.createGain();
    low.type = "sine";
    low.frequency.setValueAtTime(190, t);
    low.frequency.exponentialRampToValueAtTime(95, t + 0.1);
    sfxEnvelope(g1, t, 0.5, 0.006, 0.11);
    low.connect(g1);
    g1.connect(sfxGainNode);
    low.start(t);
    low.stop(t + 0.15);

    const hi = audioCtx.createOscillator();
    const g2 = audioCtx.createGain();
    hi.type = "triangle";
    hi.frequency.setValueAtTime(600, t);
    hi.frequency.exponentialRampToValueAtTime(220, t + 0.06);
    sfxEnvelope(g2, t, 0.28, 0.004, 0.055);
    hi.connect(g2);
    g2.connect(sfxGainNode);
    hi.start(t);
    hi.stop(t + 0.1);
  }

  function playSfxGameOver() {
    if (!sfxAllowed()) return;
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.38);
    sfxEnvelope(g, t, 0.35, 0.02, 0.36);
    o.connect(g);
    g.connect(sfxGainNode);
    o.start(t);
    o.stop(t + 0.45);
  }

  function playMusicVoice(when, freqHz, duration, type, peakGain) {
    if (!audioCtx || !musicGainNode || freqHz <= 0) return;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqHz, when);
    const lo = 0.0008;
    const hi = Math.max(lo + 0.001, peakGain);
    g.gain.setValueAtTime(lo, when);
    g.gain.exponentialRampToValueAtTime(hi, when + 0.018);
    g.gain.exponentialRampToValueAtTime(lo, when + duration);
    osc.connect(g);
    g.connect(musicGainNode);
    osc.start(when);
    osc.stop(when + duration + 0.04);
  }

  function scheduleMusicNotes() {
    if (!musicActive || musicMuted || !audioCtx || !musicGainNode) return;
    const now = audioCtx.currentTime;
    const lookAhead = 0.14;
    while (nextMusicTime < now + lookAhead) {
      const i = musicStep % MELODY_HZ.length;
      playMusicVoice(nextMusicTime, MELODY_HZ[i], 0.11, "triangle", 0.052);
      if (BASS_HZ[i] > 0) {
        playMusicVoice(nextMusicTime, BASS_HZ[i], 0.22, "sine", 0.038);
      }
      nextMusicTime += MUSIC_STEP;
      musicStep += 1;
    }
  }

  async function beginGameMusic() {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
        musicGainNode = audioCtx.createGain();
        musicGainNode.gain.value = musicMuted ? 0 : MUSIC_VOL;
        musicGainNode.connect(audioCtx.destination);
        sfxGainNode = audioCtx.createGain();
        sfxGainNode.gain.value = musicMuted ? 0 : SFX_VOL;
        sfxGainNode.connect(audioCtx.destination);
      }
      await audioCtx.resume();
      const t = audioCtx.currentTime;
      if (musicGainNode) {
        musicGainNode.gain.cancelScheduledValues(t);
        musicGainNode.gain.setValueAtTime(musicGainNode.gain.value, t);
        if (!musicMuted) {
          musicGainNode.gain.linearRampToValueAtTime(MUSIC_VOL, t + 0.08);
        }
      }
      if (sfxGainNode) {
        sfxGainNode.gain.cancelScheduledValues(t);
        sfxGainNode.gain.setValueAtTime(sfxGainNode.gain.value, t);
        if (!musicMuted) {
          sfxGainNode.gain.linearRampToValueAtTime(SFX_VOL, t + 0.08);
        }
      }
      musicStep = 0;
      nextMusicTime = t + 0.05;
      musicActive = true;
    } catch {
      musicActive = false;
    }
  }

  function endGameMusic() {
    musicActive = false;
    if (audioCtx && musicGainNode) {
      const t = audioCtx.currentTime;
      musicGainNode.gain.cancelScheduledValues(t);
      musicGainNode.gain.setValueAtTime(musicGainNode.gain.value, t);
      musicGainNode.gain.linearRampToValueAtTime(0, t + 0.3);
    }
  }

  function toggleMusicMute() {
    musicMuted = !musicMuted;
    syncMusicButton();
    if (!audioCtx) return;
    if (musicMuted) {
      setMusicGainTarget(0, 0.12);
      setSfxGainTarget(0, 0.12);
    } else if (musicActive) {
      setMusicGainTarget(MUSIC_VOL, 0.15);
      setSfxGainTarget(SFX_VOL, 0.15);
    } else {
      if (musicGainNode) musicGainNode.gain.value = MUSIC_VOL;
      if (sfxGainNode) sfxGainNode.gain.value = SFX_VOL;
    }
  }

  function resetGame() {
    score = 0;
    spawnAcc = 0;
    difficulty = 1;
    items = [];
    bullets = [];
    speedBoostT = 0;
    gunT = 0;
    shootCd = 0;
    player.x = (W - player.w) / 2;
    player.speed = BASE_SPEED;
    scoreEl.textContent = "0";
    syncBuffHud();
  }

  function spawnItem() {
    const r = rand(10, 16);
    const roll = Math.random();
    let kind;
    if (roll < 0.08) kind = "boost";
    else if (roll < 0.16) kind = "gun";
    else if (roll < 0.58) kind = "star";
    else kind = "rock";
    const baseVy =
      kind === "star"
        ? rand(120, 200)
        : kind === "rock"
          ? rand(140, 240)
          : rand(95, 160);
    items.push({
      x: rand(r + 8, W - r - 8),
      y: -r - 4,
      r,
      vy: baseVy * (0.85 + difficulty * 0.12),
      kind,
    });
  }

  function tryShoot() {
    if (gunT <= 0 || shootCd > 0) return;
    const cx = player.x + player.w / 2;
    bullets.push({
      x: cx,
      y: player.y + 4,
      vy: -BULLET_SPEED,
      r: 4,
    });
    shootCd = SHOOT_INTERVAL;
    playSfxShoot();
  }

  function circleHit(px, py, pw, ph, cx, cy, cr) {
    const nx = Math.max(px, Math.min(cx, px + pw));
    const ny = Math.max(py, Math.min(cy, py + ph));
    const dx = cx - nx;
    const dy = cy - ny;
    return dx * dx + dy * dy < cr * cr;
  }

  function drawPlayer() {
    const { x, y, w, h } = player;
    const cx = x + w / 2;
    ctx.save();

    const hullGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    hullGrad.addColorStop(0, "#3d4a5c");
    hullGrad.addColorStop(0.45, "#2d333b");
    hullGrad.addColorStop(1, "#21262d");

    ctx.beginPath();
    ctx.moveTo(cx, y + h * 0.06);
    ctx.lineTo(x + w * 0.82, y + h * 0.32);
    ctx.lineTo(x + w * 0.98, y + h * 0.52);
    ctx.lineTo(x + w * 0.72, y + h * 0.64);
    ctx.lineTo(x + w * 0.58, y + h);
    ctx.lineTo(cx + w * 0.14, y + h * 0.9);
    ctx.lineTo(cx + w * 0.14, y + h);
    ctx.lineTo(cx - w * 0.14, y + h);
    ctx.lineTo(cx - w * 0.14, y + h * 0.9);
    ctx.lineTo(x + w * 0.42, y + h);
    ctx.lineTo(x + w * 0.28, y + h * 0.64);
    ctx.lineTo(x + w * 0.02, y + h * 0.52);
    ctx.lineTo(x + w * 0.18, y + h * 0.32);
    ctx.closePath();
    ctx.fillStyle = hullGrad;
    ctx.fill();
    ctx.strokeStyle = gunT > 0 ? "#d68ef9" : "#79c0ff";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(cx, y + h * 0.38, w * 0.14, h * 0.12, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(88, 166, 255, 0.35)";
    ctx.fill();
    ctx.strokeStyle = "rgba(121, 192, 255, 0.7)";
    ctx.lineWidth = 1;
    ctx.stroke();

    if (gunT > 0) {
      ctx.fillStyle = "rgba(214, 142, 249, 0.5)";
      ctx.fillRect(cx - 3, y + 2, 6, 8);
    }

    ctx.fillStyle = "#484f58";
    ctx.fillRect(cx - w * 0.2, y + h * 0.78, w * 0.14, h * 0.2);
    ctx.fillRect(cx + w * 0.06, y + h * 0.78, w * 0.14, h * 0.2);

    const flame = ctx.createLinearGradient(cx, y + h, cx, y + h + 14);
    if (speedBoostT > 0) {
      flame.addColorStop(0, "rgba(100, 200, 255, 0.95)");
      flame.addColorStop(0.45, "rgba(80, 160, 255, 0.5)");
      flame.addColorStop(1, "rgba(60, 120, 255, 0)");
    } else {
      flame.addColorStop(0, "rgba(255, 140, 66, 0.9)");
      flame.addColorStop(0.5, "rgba(255, 90, 40, 0.45)");
      flame.addColorStop(1, "rgba(255, 60, 20, 0)");
    }
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.18, y + h);
    ctx.quadraticCurveTo(cx - w * 0.1, y + h + (speedBoostT > 0 ? 18 : 14), cx, y + h + (speedBoostT > 0 ? 14 : 10));
    ctx.quadraticCurveTo(cx + w * 0.1, y + h + (speedBoostT > 0 ? 18 : 14), cx + w * 0.18, y + h);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawItem(it) {
    ctx.save();
    if (it.kind === "star") {
      ctx.fillStyle = "#f0c14b";
      ctx.shadowColor = "#f0c14b";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (it.kind === "rock") {
      ctx.fillStyle = "#6e7681";
      ctx.shadowColor = "rgba(0,0,0,0.4)";
      ctx.shadowBlur = 4;
      ctx.beginPath();
      ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (it.kind === "boost") {
      ctx.translate(it.x, it.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#39d4c0";
      ctx.shadowColor = "#39d4c0";
      ctx.shadowBlur = 12;
      ctx.fillRect(-it.r * 0.75, -it.r * 0.75, it.r * 1.5, it.r * 1.5);
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 1;
      ctx.strokeRect(-it.r * 0.75, -it.r * 0.75, it.r * 1.5, it.r * 1.5);
    } else if (it.kind === "gun") {
      ctx.translate(it.x, it.y);
      ctx.fillStyle = "#c084fc";
      ctx.shadowColor = "#c084fc";
      ctx.shadowBlur = 10;
      ctx.fillRect(-it.r, -it.r * 0.35, it.r * 2, it.r * 0.7);
      ctx.fillStyle = "#f0abfc";
      ctx.fillRect(it.r * 0.2, -it.r * 0.2, it.r * 1.1, it.r * 0.4);
    }
    ctx.restore();
  }

  function drawBullets() {
    ctx.save();
    for (const b of bullets) {
      const g = ctx.createLinearGradient(b.x, b.y - 6, b.x, b.y + 6);
      g.addColorStop(0, "#e0f2fe");
      g.addColorStop(0.5, "#7dd3fc");
      g.addColorStop(1, "#38bdf8");
      ctx.fillStyle = g;
      ctx.shadowColor = "#7dd3fc";
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, b.r * 0.6, b.r * 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBackground(dt) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0f1620");
    g.addColorStop(1, "#0a0e14");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    bgScroll += dt * 36;
    ctx.strokeStyle = "rgba(88, 166, 255, 0.07)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      const y = ((i * 88 + bgScroll) % (H + 44)) - 22;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  }

  function update(dt) {
    speedBoostT = Math.max(0, speedBoostT - dt);
    gunT = Math.max(0, gunT - dt);
    shootCd = Math.max(0, shootCd - dt);

    const moveSpeed = speedBoostT > 0 ? BOOST_SPEED : BASE_SPEED;

    let dx = 0;
    if (keys.has("ArrowLeft") || keys.has("a") || keys.has("A")) dx -= 1;
    if (keys.has("ArrowRight") || keys.has("d") || keys.has("D")) dx += 1;
    player.x += dx * moveSpeed * dt;
    player.x = Math.max(4, Math.min(W - player.w - 4, player.x));

    if (keys.has(" ") && gunT > 0) tryShoot();

    difficulty = 1 + Math.min(4, score / 25) * 0.35;
    const spawnRate = 0.9 + difficulty * 0.35;
    spawnAcc += dt * spawnRate;
    while (spawnAcc >= 1) {
      spawnItem();
      spawnAcc -= 1;
    }

    for (const it of items) {
      it.y += it.vy * dt;
    }

    for (const b of bullets) {
      b.y += b.vy * dt;
    }

    bullets = bullets.filter((b) => b.y > -20 && b.y < H + 20);

    for (const b of bullets) {
      for (const it of items) {
        if (it.kind !== "rock") continue;
        const ddx = b.x - it.x;
        const ddy = b.y - it.y;
        const rr = b.r + it.r;
        if (ddx * ddx + ddy * ddy >= rr * rr) continue;
        it.y = H + 999;
        b.y = -999;
        score += 1;
        scoreEl.textContent = String(score);
        playSfxRockBreak();
        break;
      }
    }

    bullets = bullets.filter((b) => b.y > -999);
    items = items.filter((it) => it.y < H + it.r + 20);

    const px = player.x;
    const py = player.y;
    const pw = player.w;
    const ph = player.h;

    for (const it of items) {
      if (!circleHit(px, py, pw, ph, it.x, it.y, it.r)) continue;
      if (it.kind === "star") {
        score += 1;
        scoreEl.textContent = String(score);
        it.y = H + 999;
        playSfxStar();
      } else if (it.kind === "rock") {
        gameOver();
        return;
      } else if (it.kind === "boost") {
        speedBoostT = BOOST_DURATION;
        it.y = H + 999;
        playSfxBoost();
      } else if (it.kind === "gun") {
        gunT = GUN_DURATION;
        it.y = H + 999;
        playSfxGunPickup();
      }
    }

    items = items.filter((it) => it.y < H + it.r + 20);
    syncBuffHud();
  }

  function gameOver() {
    playing = false;
    playSfxGameOver();
    endGameMusic();
    cancelAnimationFrame(rafId);
    overlayTitle.textContent = "Game over";
    overlayMsg.textContent = `Final score: ${score}. Cyan diamonds = speed, purple bars = gun (Space to fire).`;
    startBtn.textContent = "Play again";
    overlay.classList.remove("hidden");
  }

  function loop(t) {
    if (!playing) return;
    const dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    update(dt);
    if (!playing) return;
    drawBackground(dt);
    for (const it of items) drawItem(it);
    drawBullets();
    drawPlayer();
    scheduleMusicNotes();
    rafId = requestAnimationFrame(loop);
  }

  function start() {
    resetGame();
    overlay.classList.add("hidden");
    playing = true;
    lastT = performance.now();
    beginGameMusic();
    rafId = requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    if (["ArrowLeft", "ArrowRight", "a", "A", "d", "D"].includes(e.key)) {
      e.preventDefault();
      keys.add(e.key);
    }
    if (e.key === " ") {
      e.preventDefault();
      keys.add(" ");
    }
    if (e.key === "m" || e.key === "M") {
      e.preventDefault();
      toggleMusicMute();
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key));

  syncMusicButton();
  musicBtn.addEventListener("click", () => toggleMusicMute());

  startBtn.addEventListener("click", start);
})();
