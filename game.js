const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

// HUD elements
const levelEl = document.getElementById("levelValue");
const scoreEl = document.getElementById("scoreValue");
const speedEl = document.getElementById("speedValue");
const waterEl = document.getElementById("waterValue");
const firesEl = document.getElementById("firesValue");
const timeEl = document.getElementById("timeValue");
const livesEl = document.getElementById("livesValue");
const bestEl = document.getElementById("bestValue");
const objectiveEl = document.getElementById("objectiveText");

// Overlay elements
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlaySubtitle = document.getElementById("overlaySubtitle");
const finalScoreBox = document.getElementById("finalScoreBox");
const finalScoreValue = document.getElementById("finalScoreValue");
const startBtn = document.getElementById("startBtn");

// Game constants & dynamic road geometry
const W = canvas.width;
const H = canvas.height;
const LANE_COUNT = 4;
let ROAD_LEFT = 190;
let ROAD_RIGHT = W - 190;
let ROAD_WIDTH = ROAD_RIGHT - ROAD_LEFT;
let LANE_WIDTH = ROAD_WIDTH / LANE_COUNT;

function updateRoadGeometry() {
  const margin = level >= 2 ? 235 : 190; // Narrower streets in Level 2+
  ROAD_LEFT = margin;
  ROAD_RIGHT = W - margin;
  ROAD_WIDTH = ROAD_RIGHT - ROAD_LEFT;
  LANE_WIDTH = ROAD_WIDTH / LANE_COUNT;
}

// Game state
let state = "start"; // "start" | "playing" | "gameover"
let score = 0;
let bestScore = Number(localStorage.getItem("fireTruckRunBest") || 0);
let lives = 3;
let MAX_WATER = 100;
let water = MAX_WATER;
let baseSpeed = 5.5;
let speed = baseSpeed;
let roadOffset = 0;
let sirenTimer = 0;
let boostTimer = 0;
let invulnTimer = 0;
let spawnTimer = 0;
let pickupTimer = 0;
let shakeTimer = 0;
let feedbackTimer = 0;
let feedbackText = "";
let feedbackColor = "#ef4444";

bestEl.textContent = bestScore;

// Input state
const keys = {};
window.addEventListener("keydown", (e) => {
  keys[e.code] = true;
  if (e.code === "Space" && state === "playing") {
    e.preventDefault();
  }
});
window.addEventListener("keyup", (e) => {
  keys[e.code] = false;
});

// Player Fire Truck
const player = {
  x: W / 2 - 26,
  y: H - 125,
  w: 52,
  h: 92,
  vx: 0,
  maxVx: 6.5,
};

// Entities
let traffic = [];
let pickups = [];
let particles = [];
let buildings = [];
let intersections = [];
let fireTargets = [];
let fireTimer = 0;
let switches = [];
let switchTimer = 0;
let switchSeqExpected = 1;

// Web Audio API synthesized feedback for switch activation
let audioCtx = null;
function playTone(freq, endFreq, duration, type = "sine", vol = 0.08) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, audioCtx.currentTime + duration);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (_) {}
}

function playSwitchSound(success = true) {
  playTone(success ? 520 : 180, success ? 880 : 140, 0.18, success ? "triangle" : "sawtooth", 0.12);
}

function playCollisionSound() {
  playTone(130, 55, 0.22, "sawtooth", 0.15);
}

function playMissionCompleteSound() {
  playTone(523, 523, 0.12, "triangle", 0.12);
  setTimeout(() => playTone(659, 659, 0.12, "triangle", 0.12), 110);
  setTimeout(() => playTone(784, 1046, 0.25, "triangle", 0.14), 220);
}

function updateAudioEffects() {
  if (state !== "playing") return;
  // Subtle engine hum every 10 frames
  if (sirenTimer % 10 === 0) {
    playTone(65 + speed * 5, null, 0.09, "triangle", 0.025);
  }
  // Alternating fire truck siren every 28 frames
  if (sirenTimer % 28 === 0) {
    const high = Math.floor(sirenTimer / 28) % 2 === 0;
    playTone(high ? 720 : 540, high ? 660 : 490, 0.22, "sine", 0.03);
  }
  // Water spray effect
  if (player.isSpraying && sirenTimer % 5 === 0) {
    playTone(320 + Math.random() * 140, 220, 0.06, "sine", 0.035);
  }
}
let cleanStreak = 0;
let floatingPopups = [];
let level = 1;
let firesExtinguished = 0;
let levelGoal = 5;
let timeLeft = 60;
let totalFiresExtinguished = 0;
let collisionsCount = 0;
let waterUsed = 0;
let guidedRouteActive = false;
let tutorialStep = 0; // 0: steer, 1: accel, 2: brake, 3: water, 4: done

// Initialize roadside cartoon buildings & intersections
function initBuildings() {
  buildings = [];
  intersections = level >= 2 ? [-220, 120, 400] : [-220, 260];
  const colors = ["#f97316", "#ec4899", "#8b5cf6", "#14b8a6", "#eab308", "#06b6d4"];
  for (let y = -120; y < H + 120; y += 130) {
    buildings.push({
      side: "left",
      y,
      w: 112 + (Math.abs(y) % 24),
      h: 95,
      color: colors[Math.abs(y) % colors.length],
      hasTree: y % 260 === 0,
      hasHydrant: y % 390 === 0,
    });
    buildings.push({
      side: "right",
      y: y + 40,
      w: 112 + (Math.abs(y + 15) % 24),
      h: 95,
      color: colors[Math.abs(y + 1) % colors.length],
      hasTree: (y + 130) % 260 === 0,
      hasHydrant: (y + 260) % 390 === 0,
    });
  }
}

function resetGame() {
  score = 0;
  lives = 3;
  water = MAX_WATER;
  baseSpeed = 5.5;
  speed = baseSpeed;
  boostTimer = 0;
  invulnTimer = 0;
  spawnTimer = 0;
  pickupTimer = 0;
  player.x = W / 2 - player.w / 2;
  player.vx = 0;
  traffic = [];
  pickups = [];
  particles = [];
  fireTargets = [];
  fireTimer = 0;
  switches = [];
  switchTimer = 0;
  switchSeqExpected = 1;
  cleanStreak = 0;
  floatingPopups = [];
  level = 1;
  MAX_WATER = 100;
  updateRoadGeometry();
  firesExtinguished = 0;
  levelGoal = 5;
  timeLeft = 60;
  totalFiresExtinguished = 0;
  collisionsCount = 0;
  waterUsed = 0;
  water = MAX_WATER;
  guidedRouteActive = true;
  tutorialStep = 0;
  initBuildings();

  // Level 1: Spawn multiple fire targets along the route
  fireTargets.push(
    {
      kind: "zone",
      x: W / 2 - 30,
      y: 40,
      w: 60,
      h: 60,
      intensity: 100,
      maxIntensity: 100,
      extinguished: false,
      isFirstEmergency: true,
    },
    {
      kind: "vehicle",
      x: ROAD_LEFT + LANE_WIDTH * 0.5 - 22,
      y: -220,
      w: 44,
      h: 74,
      intensity: 100,
      maxIntensity: 100,
      extinguished: false,
    },
    {
      kind: "building",
      x: ROAD_RIGHT + 45,
      y: -440,
      w: 70,
      h: 70,
      intensity: 100,
      maxIntensity: 100,
      extinguished: false,
    }
  );

  feedbackTimer = 95;
  feedbackText = "LEVEL 1: FOLLOW ROUTE TO FIRE!";
  feedbackColor = "#facc15";
  updateHUD();
}

function startGame() {
  resetGame();
  state = "playing";
  overlay.classList.add("hidden");
}

function gameOver(reason = "Great driving, Chief! Ready for another rescue run?") {
  state = "gameover";
  if (score > bestScore) {
    bestScore = Math.floor(score);
    localStorage.setItem("fireTruckRunBest", bestScore);
    bestEl.textContent = bestScore;
  }
  overlayTitle.textContent = timeLeft <= 0 ? "TIME'S UP!" : "GAME OVER!";
  overlaySubtitle.textContent = `${reason} | Fires: ${totalFiresExtinguished} | Collisions: ${collisionsCount} | Water Used: ${Math.round(waterUsed)}%`;
  finalScoreValue.textContent = Math.floor(score);
  finalScoreBox.classList.remove("hidden");
  startBtn.textContent = "PLAY AGAIN!";
  overlay.classList.remove("hidden");
}

function levelComplete(missionPts) {
  state = "levelcomplete";
  if (score > bestScore) {
    bestScore = Math.floor(score);
    localStorage.setItem("fireTruckRunBest", bestScore);
    bestEl.textContent = bestScore;
  }
  overlayTitle.textContent = `LEVEL ${level} COMPLETE!`;
  overlaySubtitle.textContent = `Mission Bonus: +${missionPts} | Fires: ${totalFiresExtinguished} | Collisions: ${collisionsCount}`;
  finalScoreValue.textContent = Math.floor(score);
  finalScoreBox.classList.remove("hidden");
  startBtn.textContent = "CONTINUE";
  overlay.classList.remove("hidden");
}

function nextLevel() {
  level++;
  updateRoadGeometry();
  baseSpeed = 5.5 + (level - 1) * 1.0;
  MAX_WATER = level >= 2 ? 70 : 100; // Strict water resource cap in Level 2+
  firesExtinguished = 0;
  levelGoal += 2;
  timeLeft += 25;
  water = MAX_WATER;
  traffic = [];
  fireTargets = [];
  pickups = [];
  switches = [];
  switchTimer = 0;
  switchSeqExpected = 1;
  initBuildings();

  if (level >= 2) {
    // Interconnected Level 2+ objective: locked fire + sequential switches + barrier
    fireTargets.push({
      kind: "building",
      x: ROAD_RIGHT + 45,
      y: -140,
      w: 70,
      h: 70,
      intensity: 100,
      maxIntensity: 100,
      extinguished: false,
      locked: true,
    });
    switches.push({
      kind: "barrier_gate",
      seq: 1,
      x: ROAD_LEFT + LANE_WIDTH * 1.5 - 26,
      y: -20,
      w: 52,
      h: 44,
      activated: false,
    });
    feedbackTimer = 85;
    feedbackText = "LEVEL 2: HIT SWITCHES #1→#2 & CONSERVE WATER!";
    feedbackColor = "#facc15";
  }

  state = "playing";
  overlay.classList.add("hidden");
  updateHUD();
}

startBtn.addEventListener("click", () => {
  if (state === "levelcomplete") {
    nextLevel();
  } else {
    startGame();
  }
});

function updateHUD() {
  levelEl.textContent = level;
  scoreEl.textContent = Math.floor(score);
  const mph = Math.round(speed * 11);
  speedEl.textContent = `${mph} MPH`;
  waterEl.textContent = `${Math.ceil(water)}%`;
  waterEl.style.color = water <= 0 ? "#ef4444" : "#7dd3fc";
  firesEl.textContent = `${firesExtinguished}/${levelGoal}`;
  timeEl.textContent = `${Math.max(0, Math.ceil(timeLeft))}s`;
  timeEl.style.color = timeLeft <= 10 ? "#ef4444" : "#facc15";
  livesEl.textContent = "❤️".repeat(Math.max(0, lives));
  objectiveEl.textContent =
    level === 1
      ? `Objective: Follow the route & extinguish ${levelGoal} fires (${firesExtinguished}/${levelGoal})`
      : `Objective: Hit Switches #1→#2, conserve water (${Math.ceil(water)}%), & extinguish ${levelGoal} fires (${firesExtinguished}/${levelGoal})`;
}

// Spawn traffic car, cone, parked vehicle, or road barrier
function spawnTraffic() {
  const lane = Math.floor(Math.random() * LANE_COUNT);
  const laneCenter = ROAD_LEFT + lane * LANE_WIDTH + LANE_WIDTH / 2;
  const roll = Math.random();

  if (level >= 2 && roll < 0.22) {
    // Road barrier
    traffic.push({
      type: "barrier",
      x: laneCenter - 26,
      y: -45,
      w: 52,
      h: 20,
      vy: 0,
      color: "#f97316",
    });
  } else if (level >= 2 && roll < 0.42) {
    // Parked vehicle on outer lanes
    const outerLane = Math.random() < 0.5 ? 0 : LANE_COUNT - 1;
    const outerCenter = ROAD_LEFT + outerLane * LANE_WIDTH + LANE_WIDTH / 2;
    traffic.push({
      type: "parked",
      x: outerCenter - 21,
      y: -95,
      w: 42,
      h: 74,
      vy: 0,
      color: "#64748b",
    });
  } else if (roll < 0.22) {
    traffic.push({
      type: "cone",
      x: laneCenter - 16,
      y: -50,
      w: 32,
      h: 32,
      vy: 0,
      color: "#f97316",
    });
  } else {
    const carColors = ["#facc15", "#3b82f6", "#22c55e", "#a855f7", "#ec4899"];
    traffic.push({
      type: "car",
      x: laneCenter - 22,
      y: -95,
      w: 44,
      h: 76,
      vy: 1.5 + Math.random() * 2.2,
      color: carColors[Math.floor(Math.random() * carColors.length)],
    });
  }
}

// Spawn fire targets (burning building, burning vehicle, or designated fire zone)
function spawnFireTarget() {
  const kinds = ["zone", "vehicle", "building"];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  const lane = Math.floor(Math.random() * LANE_COUNT);
  const laneCenter = ROAD_LEFT + lane * LANE_WIDTH + LANE_WIDTH / 2;

  if (kind === "building") {
    const isLeft = Math.random() < 0.5;
    fireTargets.push({
      kind: "building",
      x: isLeft ? ROAD_LEFT - 115 : ROAD_RIGHT + 45,
      y: -90,
      w: 70,
      h: 70,
      intensity: 100,
      maxIntensity: 100,
      extinguished: false,
    });
  } else if (kind === "vehicle") {
    fireTargets.push({
      kind: "vehicle",
      x: laneCenter - 22,
      y: -95,
      w: 44,
      h: 74,
      intensity: 100,
      maxIntensity: 100,
      extinguished: false,
    });
  } else {
    fireTargets.push({
      kind: "zone",
      x: laneCenter - 30,
      y: -70,
      w: 60,
      h: 60,
      intensity: 100,
      maxIntensity: 100,
      extinguished: false,
    });
  }
}

// Spawn interactive environmental switch (with sequence #1 or #2)
function spawnSwitch() {
  const lane = Math.floor(Math.random() * LANE_COUNT);
  const laneCenter = ROAD_LEFT + lane * LANE_WIDTH + LANE_WIDTH / 2;
  const kind = Math.random() < 0.6 ? "barrier_gate" : "signal_green";
  const seq = switchSeqExpected <= 2 ? switchSeqExpected : 1;
  switches.push({
    kind,
    seq,
    x: laneCenter - 26,
    y: -60,
    w: 52,
    h: 44,
    activated: false,
  });
}

// Spawn water drop pickup
function spawnPickup() {
  const lane = Math.floor(Math.random() * LANE_COUNT);
  const laneCenter = ROAD_LEFT + lane * LANE_WIDTH + LANE_WIDTH / 2;
  pickups.push({
    x: laneCenter,
    y: -40,
    r: 16,
  });
}

function addPopup(x, y, text, color = "#facc15") {
  floatingPopups.push({ x, y, text, color, life: 45 });
}

function addParticles(x, y, color, count = 10) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 6,
      vy: (Math.random() - 0.5) * 6,
      life: 25 + Math.random() * 15,
      color,
      size: 4 + Math.random() * 5,
    });
  }
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

// Update loop
function update() {
  sirenTimer++;
  if (state !== "playing") {
    // Gentle idle road scroll on start screen
    roadOffset = (roadOffset + 2) % 60;
    return;
  }

  // Countdown timer & audio effects
  updateAudioEffects();
  timeLeft -= 1 / 60;
  if (timeLeft <= 0) {
    timeLeft = 0;
    updateHUD();
    gameOver("Time ran out!");
    return;
  }

  // Interactive Tutorial Progression
  if (tutorialStep === 0 && (keys["ArrowLeft"] || keys["KeyA"] || keys["ArrowRight"] || keys["KeyD"])) {
    tutorialStep = 1;
  } else if (tutorialStep === 1 && (keys["ArrowUp"] || keys["KeyW"])) {
    tutorialStep = 2;
  } else if (tutorialStep === 2 && (keys["ArrowDown"] || keys["KeyS"])) {
    tutorialStep = 3;
  } else if (tutorialStep === 3 && keys["Space"] && water > 0) {
    tutorialStep = 4;
    feedbackTimer = 50;
    feedbackText = "TUTORIAL COMPLETE!";
    feedbackColor = "#22c55e";
  }

  // Speed, Acceleration, Friction & Speed Limits
  const minSpeed = 3.0;
  const maxSpeed = boostTimer > 0 ? 13.5 : 10.5 + Math.min(2.0, score / 1000);
  const cruiseSpeed = baseSpeed + Math.min(3.5, score / 900);

  if (keys["ArrowUp"] || keys["KeyW"]) {
    speed += 0.25;
  } else if (keys["ArrowDown"] || keys["KeyS"]) {
    speed -= 0.35;
  } else {
    // Natural road friction toward cruise speed
    speed += (cruiseSpeed - speed) * 0.04;
  }

  if (boostTimer > 0) {
    speed += 0.4;
    boostTimer--;
    if (sirenTimer % 3 === 0) {
      addParticles(player.x + player.w / 2, player.y + player.h, "#38bdf8", 2);
    }
  }
  speed = Math.max(minSpeed, Math.min(maxSpeed, speed));

  // Responsive Steering with lateral friction
  if (keys["ArrowLeft"] || keys["KeyA"]) {
    player.vx = Math.max(-player.maxVx, player.vx - 1.4);
  } else if (keys["ArrowRight"] || keys["KeyD"]) {
    player.vx = Math.min(player.maxVx, player.vx + 1.4);
  } else {
    player.vx *= 0.8;
  }

  player.x += player.vx;

  // Road boundary collision detection & feedback
  if (player.x < ROAD_LEFT + 8) {
    player.x = ROAD_LEFT + 8;
    if (player.vx < -1.5) {
      shakeTimer = 6;
      addParticles(player.x, player.y + player.h / 2, "#facc15", 5);
    }
    player.vx = 0;
  }
  if (player.x + player.w > ROAD_RIGHT - 8) {
    player.x = ROAD_RIGHT - 8 - player.w;
    if (player.vx > 1.5) {
      shakeTimer = 6;
      addParticles(player.x + player.w, player.y + player.h / 2, "#facc15", 5);
    }
    player.vx = 0;
  }

  if (shakeTimer > 0) shakeTimer--;
  if (feedbackTimer > 0) feedbackTimer--;

  // Scroll road, intersections & buildings
  roadOffset = (roadOffset + speed) % 60;
  for (let i = 0; i < intersections.length; i++) {
    intersections[i] += speed;
    if (intersections[i] > H + 140) {
      intersections[i] = -180;
    }
  }
  for (const b of buildings) {
    b.y += speed * 0.85;
    if (b.y > H + 60) {
      b.y = -120;
    }
  }

  // Score & Clean Driving Streak (avoiding collisions)
  score += speed * 0.18;
  cleanStreak++;
  if (cleanStreak > 0 && cleanStreak % 180 === 0) {
    score += 25;
    addPopup(player.x + player.w / 2, player.y - 12, "+25 CLEAN DRIVE!", "#4ade80");
  }

  // Spawning (Level 1 has minimal obstacles; Level 2+ is faster & denser)
  spawnTimer++;
  const baseInterval = level === 1 && score < 400 ? 95 : level >= 2 ? 48 : 65;
  const spawnInterval = Math.max(24, baseInterval - Math.floor(score / 250));
  if (spawnTimer >= spawnInterval) {
    spawnTimer = 0;
    spawnTraffic();
  }

  pickupTimer++;
  if (pickupTimer >= 95) {
    pickupTimer = 0;
    spawnPickup();
  }

  fireTimer++;
  if (fireTimer >= 130) {
    fireTimer = 0;
    spawnFireTarget();
  }

  switchTimer++;
  if (switchTimer >= 210) {
    switchTimer = 0;
    spawnSwitch();
  }

  if (invulnTimer > 0) invulnTimer--;

  // Update traffic
  for (let i = traffic.length - 1; i >= 0; i--) {
    const t = traffic[i];
    t.y += speed - t.vy;

    if (invulnTimer <= 0 && rectsOverlap(player, t)) {
      lives--;
      collisionsCount++;
      cleanStreak = 0;
      invulnTimer = 75;
      shakeTimer = 14;
      playCollisionSound();
      speed = Math.max(3.0, speed * 0.6);
      feedbackTimer = 45;
      feedbackText = t.type === "cone" ? "CONE HIT! -1 LIFE" : "CRASH! -1 LIFE";
      feedbackColor = "#ef4444";
      addParticles(player.x + player.w / 2, player.y + player.h / 2, "#ef4444", 16);
      traffic.splice(i, 1);
      if (lives <= 0) {
        updateHUD();
        gameOver();
        return;
      }
      continue;
    }

    if (t.y > H + 100) {
      traffic.splice(i, 1);
    }
  }

  // Update pickups
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.y += speed;

    const hitBox = { x: p.x - p.r, y: p.y - p.r, w: p.r * 2, h: p.r * 2 };
    if (rectsOverlap(player, hitBox)) {
      score += 50;
      if (level === 1) {
        water = Math.min(MAX_WATER, water + 25);
      }
      addParticles(p.x, p.y, "#38bdf8", 12);
      pickups.splice(i, 1);
      continue;
    }

    if (p.y > H + 50) {
      pickups.splice(i, 1);
    }
  }

  // Update interactive environmental switches
  for (let i = switches.length - 1; i >= 0; i--) {
    const sw = switches[i];
    sw.y += speed;

    if (!sw.activated && rectsOverlap(player, sw)) {
      if (sw.seq === switchSeqExpected) {
        sw.activated = true;
        playSwitchSound(true);
        score += 75;
        addPopup(sw.x + sw.w / 2, sw.y, `+75 SEQ #${sw.seq}!`, "#22c55e");
        addParticles(sw.x + sw.w / 2, sw.y + sw.h / 2, "#22c55e", 14);
        switchSeqExpected = switchSeqExpected === 1 ? 2 : 1;

        // Unlock any locked fire targets once sequence 2 completes
        if (switchSeqExpected === 1) {
          for (const f of fireTargets) {
            if (f.locked) f.locked = false;
          }
          feedbackTimer = 45;
          feedbackText = "🔓 ROUTE UNLOCKED!";
          feedbackColor = "#22c55e";
        } else if (sw.kind === "barrier_gate") {
          traffic = traffic.filter((t) => t.type !== "barrier");
          feedbackTimer = 45;
          feedbackText = "🚧 BARRIERS OPENED!";
          feedbackColor = "#22c55e";
        } else {
          for (const t of traffic) {
            if (t.type === "car") t.vy = -4;
          }
          feedbackTimer = 45;
          feedbackText = "🚦 GREEN SIGNAL!";
          feedbackColor = "#38bdf8";
        }
      } else {
        playSwitchSound(false);
        feedbackTimer = 35;
        feedbackText = `NEED SWITCH #${switchSeqExpected} FIRST!`;
        feedbackColor = "#ef4444";
      }
    }

    if (sw.y > H + 80) {
      switches.splice(i, 1);
    }
  }

  // Update fire targets & active water deployment (SPACE)
  const WATER_RANGE = 230;
  const nozzleX = player.x + player.w / 2;
  const nozzleY = player.y + 24;
  let activeWaterTarget = null;
  const canSpray = keys["Space"] && water > 0;

  if (keys["Space"] && water <= 0 && feedbackTimer <= 0) {
    feedbackTimer = 30;
    feedbackText = "TANK EMPTY!";
    feedbackColor = "#ef4444";
  }

  // Lose condition: mission impossible if out of water with no pickups left
  if (water <= 0 && pickups.length === 0 && firesExtinguished < levelGoal) {
    updateHUD();
    gameOver("Out of water! Mission impossible.");
    return;
  }

  for (let i = fireTargets.length - 1; i >= 0; i--) {
    const f = fireTargets[i];
    f.y += speed;

    if (!f.extinguished && !f.locked && canSpray) {
      const tx = f.x + f.w / 2;
      const ty = f.y + f.h / 2;
      const dist = Math.hypot(tx - nozzleX, ty - nozzleY);
      const inDirection = ty <= player.y + player.h * 0.65; // ahead or alongside
      if (dist <= WATER_RANGE && inDirection) {
        activeWaterTarget = { x: tx, y: ty, target: f };
      }
    }

    if (f.y > H + 100) {
      fireTargets.splice(i, 1);
    }
  }

  // Calculated water consumption: accurate aiming uses less water than spraying empty air
  if (canSpray) {
    const cost = activeWaterTarget ? 0.32 : 0.55;
    water = Math.max(0, water - cost);
    waterUsed += cost;
  }

  if (canSpray && activeWaterTarget) {
    const f = activeWaterTarget.target;
    f.intensity = Math.max(0, f.intensity - 2.6);
    if (sirenTimer % 3 === 0) {
      addParticles(activeWaterTarget.x, activeWaterTarget.y, "#bae6fd", 2);
    }
    if (f.intensity <= 0 && !f.extinguished) {
      f.extinguished = true;
      if (f.isFirstEmergency) guidedRouteActive = false;
      firesExtinguished++;
      totalFiresExtinguished++;
      let pts = 150;
      let tag = "FIRE OUT!";
      if (f.y < H * 0.5 || speed >= 7.5) {
        pts += 50;
        tag = "QUICK SAVE!";
      }
      if (water >= 50) {
        pts += 30;
      }
      score += pts;
      feedbackTimer = 40;
      feedbackText = `${tag} +${pts}`;
      feedbackColor = "#22c55e";
      addPopup(activeWaterTarget.x, activeWaterTarget.y - 20, `+${pts}`, "#facc15");
      addParticles(activeWaterTarget.x, activeWaterTarget.y, "#38bdf8", 18);

      if (firesExtinguished >= levelGoal) {
        const timeBonus = Math.ceil(timeLeft) * 5;
        const cleanBonus = collisionsCount === 0 ? 100 : 0;
        const missionPts = 300 + timeBonus + cleanBonus;
        score += missionPts;
        playMissionCompleteSound();
        updateHUD();
        levelComplete(missionPts);
        return;
      }
    }
  }
  player.waterTarget = canSpray ? activeWaterTarget : null;
  player.isSpraying = canSpray;

  // Update particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.x += pt.vx;
    pt.y += pt.vy;
    pt.life--;
    if (pt.life <= 0) particles.splice(i, 1);
  }

  // Update floating score popups
  for (let i = floatingPopups.length - 1; i >= 0; i--) {
    const pop = floatingPopups[i];
    pop.y -= 1.2;
    pop.life--;
    if (pop.life <= 0) floatingPopups.splice(i, 1);
  }

  updateHUD();
}

// Drawing helpers
function drawRoundedRect(x, y, w, h, r, fill, stroke = "#0f172a", lineWidth = 3) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function drawEnvironment() {
  // Grass verges
  ctx.fillStyle = "#4ade80";
  ctx.fillRect(0, 0, ROAD_LEFT, H);
  ctx.fillRect(ROAD_RIGHT, 0, W - ROAD_RIGHT, H);

  // Sidewalks
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(ROAD_LEFT - 30, 0, 30, H);
  ctx.fillRect(ROAD_RIGHT, 0, 30, H);

  // Sidewalk tile seams
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  for (let sy = (roadOffset % 40) - 40; sy < H; sy += 40) {
    ctx.beginPath();
    ctx.moveTo(ROAD_LEFT - 30, sy);
    ctx.lineTo(ROAD_LEFT, sy);
    ctx.moveTo(ROAD_RIGHT, sy);
    ctx.lineTo(ROAD_RIGHT + 30, sy);
    ctx.stroke();
  }

  // Asphalt main road
  ctx.fillStyle = "#334155";
  ctx.fillRect(ROAD_LEFT, 0, ROAD_WIDTH, H);

  // Cross-street intersections
  for (const iy of intersections) {
    // Crossroad asphalt
    ctx.fillStyle = "#334155";
    ctx.fillRect(0, iy, W, 96);

    // Crossroad dashed center line
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 14]);
    ctx.beginPath();
    ctx.moveTo(0, iy + 48);
    ctx.lineTo(ROAD_LEFT - 10, iy + 48);
    ctx.moveTo(ROAD_RIGHT + 10, iy + 48);
    ctx.lineTo(W, iy + 48);
    ctx.stroke();
    ctx.setLineDash([]);

    // Zebra crosswalks on main road
    ctx.fillStyle = "#f8fafc";
    for (let cx = ROAD_LEFT + 14; cx < ROAD_RIGHT - 20; cx += 28) {
      ctx.fillRect(cx, iy - 16, 16, 12);
      ctx.fillRect(cx, iy + 100, 16, 12);
    }
  }

  // Road curbs
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(ROAD_LEFT, 0);
  ctx.lineTo(ROAD_LEFT, H);
  ctx.moveTo(ROAD_RIGHT, 0);
  ctx.lineTo(ROAD_RIGHT, H);
  ctx.stroke();

  // Center double-yellow divider
  const centerX = ROAD_LEFT + ROAD_WIDTH / 2;
  ctx.strokeStyle = "#facc15";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(centerX - 3, 0);
  ctx.lineTo(centerX - 3, H);
  ctx.moveTo(centerX + 3, 0);
  ctx.lineTo(centerX + 3, H);
  ctx.stroke();

  // Dashed white traffic lane lines
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 4;
  ctx.setLineDash([30, 30]);
  ctx.lineDashOffset = -roadOffset;
  for (let i = 1; i < LANE_COUNT; i++) {
    if (i === LANE_COUNT / 2) continue;
    const lx = ROAD_LEFT + i * LANE_WIDTH;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, H);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Cartoon buildings (slightly angled 2.5D roof) & environmental decorations
  for (const b of buildings) {
    // Skip drawing buildings directly over an intersection
    const overIntersection = intersections.some(
      (iy) => b.y + b.h > iy - 6 && b.y < iy + 102
    );
    if (overIntersection) continue;

    const bx = b.side === "left" ? 16 : ROAD_RIGHT + 44;
    // Building body
    drawRoundedRect(bx, b.y, b.w, b.h, 10, b.color, "#0f172a", 3);
    // Roof cap
    drawRoundedRect(bx + 6, b.y + 6, b.w - 12, 22, 6, "rgba(255,255,255,0.28)", "#0f172a", 2);

    // Windows
    ctx.fillStyle = "#fef08a";
    for (let wx = bx + 14; wx < bx + b.w - 22; wx += 26) {
      for (let wy = b.y + 36; wy < b.y + b.h - 20; wy += 26) {
        ctx.fillRect(wx, wy, 14, 15);
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        ctx.strokeRect(wx, wy, 14, 15);
      }
    }

    // Roadside trees
    if (b.hasTree) {
      const tx = b.side === "left" ? ROAD_LEFT - 44 : ROAD_RIGHT + 44;
      ctx.beginPath();
      ctx.arc(tx, b.y + 45, 16, 0, Math.PI * 2);
      ctx.fillStyle = "#16a34a";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#0f172a";
      ctx.stroke();
    }

    // Fire hydrants on sidewalk
    if (b.hasHydrant) {
      const hx = b.side === "left" ? ROAD_LEFT - 15 : ROAD_RIGHT + 15;
      ctx.beginPath();
      ctx.arc(hx, b.y + 72, 6, 0, Math.PI * 2);
      ctx.fillStyle = "#ef4444";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#0f172a";
      ctx.stroke();
    }
  }
}

function drawFireTruck() {
  if (invulnTimer > 0 && Math.floor(invulnTimer / 5) % 2 === 0) return;

  const { x, y, w, h } = player;

  // Wheels
  drawRoundedRect(x - 5, y + 12, 8, 20, 3, "#0f172a", null);
  drawRoundedRect(x + w - 3, y + 12, 8, 20, 3, "#0f172a", null);
  drawRoundedRect(x - 5, y + h - 32, 8, 20, 3, "#0f172a", null);
  drawRoundedRect(x + w - 3, y + h - 32, 8, 20, 3, "#0f172a", null);

  // Truck body (red)
  drawRoundedRect(x, y, w, h, 12, "#ef4444", "#0f172a", 3);

  // Cab windshield
  drawRoundedRect(x + 7, y + 10, w - 14, 18, 6, "#bae6fd", "#0f172a", 2);

  // White racing stripe
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x + 3, y + 36, w - 6, 7);

  // Water tank (rear/mid section)
  drawRoundedRect(x + 6, y + 46, w - 12, 38, 6, "#38bdf8", "#0f172a", 2);
  drawRoundedRect(x + 9, y + 50, w - 18, 6, 3, "#bae6fd", null);

  // Ladder on roof (centered over tank)
  drawRoundedRect(x + 15, y + 44, w - 30, 42, 4, "#e2e8f0", "#0f172a", 2);
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 2;
  for (let ly = y + 50; ly < y + 84; ly += 8) {
    ctx.beginPath();
    ctx.moveTo(x + 17, ly);
    ctx.lineTo(x + w - 17, ly);
    ctx.stroke();
  }

  // Emergency lightbar & flashing siren lights
  drawRoundedRect(x + 8, y + 29, w - 16, 7, 3, "#1e293b", "#0f172a", 1.5);
  const redActive = Math.floor(sirenTimer / 8) % 2 === 0;
  ctx.beginPath();
  ctx.arc(x + 15, y + 32.5, 5, 0, Math.PI * 2);
  ctx.fillStyle = redActive ? "#ff0000" : "#7f1d1d";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x + w - 15, y + 32.5, 5, 0, Math.PI * 2);
  ctx.fillStyle = !redActive ? "#38bdf8" : "#1e3a8a";
  ctx.fill();
}

function drawTraffic() {
  for (const t of traffic) {
    if (t.type === "cone") {
      ctx.beginPath();
      ctx.moveTo(t.x + t.w / 2, t.y);
      ctx.lineTo(t.x + t.w, t.y + t.h);
      ctx.lineTo(t.x, t.y + t.h);
      ctx.closePath();
      ctx.fillStyle = "#f97316";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#0f172a";
      ctx.stroke();
    } else if (t.type === "barrier") {
      drawRoundedRect(t.x, t.y, t.w, t.h, 5, "#f97316", "#0f172a", 3);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(t.x + 10, t.y + 3, 10, t.h - 6);
      ctx.fillRect(t.x + 32, t.y + 3, 10, t.h - 6);
    } else {
      drawRoundedRect(t.x, t.y, t.w, t.h, 10, t.color, "#0f172a", 3);
      drawRoundedRect(t.x + 6, t.y + 14, t.w - 12, 16, 4, "#bae6fd", "#0f172a", 2);
      drawRoundedRect(t.x + 6, t.y + t.h - 22, t.w - 12, 12, 4, "#bae6fd", "#0f172a", 2);
      if (t.type === "parked" && Math.floor(sirenTimer / 12) % 2 === 0) {
        ctx.fillStyle = "#facc15";
        ctx.fillRect(t.x + 4, t.y + t.h - 6, 8, 5);
        ctx.fillRect(t.x + t.w - 12, t.y + t.h - 6, 8, 5);
      }
    }
  }
}

function drawPickups() {
  for (const p of pickups) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = "#38bdf8";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#0f172a";
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("💧", p.x, p.y + 1);
  }
}

function drawAnimatedFlame(cx, cy, scale = 1) {
  const flicker = Math.sin(sirenTimer * 0.35 + cx) * 3 * scale;
  const h = 26 * scale + flicker;
  const w = 16 * scale;

  // Outer flame (orange-red)
  ctx.beginPath();
  ctx.moveTo(cx, cy - h);
  ctx.quadraticCurveTo(cx + w, cy - h * 0.35, cx + w * 0.7, cy);
  ctx.quadraticCurveTo(cx, cy + 6 * scale, cx - w * 0.7, cy);
  ctx.quadraticCurveTo(cx - w, cy - h * 0.35, cx, cy - h);
  ctx.fillStyle = "#f97316";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#0f172a";
  ctx.stroke();

  // Inner flame (bright yellow)
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.65);
  ctx.quadraticCurveTo(cx + w * 0.45, cy - h * 0.2, cx + w * 0.3, cy);
  ctx.quadraticCurveTo(cx, cy + 3 * scale, cx - w * 0.3, cy);
  ctx.quadraticCurveTo(cx - w * 0.45, cy - h * 0.2, cx, cy - h * 0.65);
  ctx.fillStyle = "#fde047";
  ctx.fill();
}

function drawGuidedRoute() {
  if (!guidedRouteActive || state !== "playing") return;
  const firstFire = fireTargets.find((f) => f.isFirstEmergency && !f.extinguished);
  if (!firstFire) {
    guidedRouteActive = false;
    return;
  }

  const startX = player.x + player.w / 2;
  const startY = player.y - 12;
  const endX = firstFire.x + firstFire.w / 2;
  const endY = firstFire.y + firstFire.h + 10;
  if (startY <= endY) return;

  ctx.save();
  ctx.strokeStyle = "rgba(250, 204, 21, 0.85)";
  ctx.lineWidth = 6;
  ctx.setLineDash([16, 14]);
  ctx.lineDashOffset = -sirenTimer * 2;
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawFireTargets() {
  for (const f of fireTargets) {
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;

    if (f.kind === "zone") {
      // Designated fire zone circle
      ctx.beginPath();
      ctx.arc(cx, cy, f.w / 2, 0, Math.PI * 2);
      ctx.fillStyle = f.extinguished ? "rgba(56, 189, 248, 0.25)" : "rgba(239, 68, 68, 0.28)";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = f.extinguished ? "#38bdf8" : "#facc15";
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (f.kind === "vehicle") {
      // Burning vehicle
      drawRoundedRect(f.x, f.y, f.w, f.h, 10, "#475569", "#0f172a", 3);
      drawRoundedRect(f.x + 6, f.y + 12, f.w - 12, 16, 4, "#1e293b", "#0f172a", 2);
    } else if (f.kind === "building") {
      // Burning building patch
      drawRoundedRect(f.x, f.y, f.w, f.h, 10, "#991b1b", "#0f172a", 3);
    }

    if (!f.extinguished) {
      const ratio = Math.max(0.25, f.intensity / f.maxIntensity);
      // Animated flame sprites scaled by fire intensity
      drawAnimatedFlame(cx - 10, cy + 6, 0.9 * ratio);
      drawAnimatedFlame(cx + 10, cy + 8, 0.85 * ratio);
      drawAnimatedFlame(cx, cy - 2, 1.15 * ratio);

      // Clear visual indicator badge + intensity progress bar
      const pulse = 1 + Math.sin(sirenTimer * 0.2) * 0.06;
      ctx.save();
      ctx.translate(cx, f.y - 18);
      ctx.scale(pulse, pulse);
      drawRoundedRect(-30, -11, 60, 18, 8, "#ef4444", "#0f172a", 2);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 10px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(f.locked ? "🔒 LOCKED" : "🔥 FIRE!", 0, -2);
      ctx.restore();

      // Intensity bar
      drawRoundedRect(cx - 26, f.y - 6, 52, 7, 3, "#1e293b", "#0f172a", 1.5);
      const fillW = Math.max(0, 48 * (f.intensity / f.maxIntensity));
      if (fillW > 0) {
        drawRoundedRect(cx - 24, f.y - 4.5, fillW, 4, 2, "#facc15", null);
      }
    } else {
      // Smoke effect (rising cartoon puffs)
      for (let s = 0; s < 3; s++) {
        const drift = ((sirenTimer * 0.8 + s * 14) % 28);
        const sx = cx + Math.sin(sirenTimer * 0.1 + s * 2) * 8;
        const sy = cy - drift;
        ctx.beginPath();
        ctx.arc(sx, sy, 9 - drift * 0.15, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(148, 163, 184, ${Math.max(0.15, 0.7 - drift / 35)})`;
        ctx.fill();
      }

      // Completed indicator
      drawRoundedRect(cx - 28, f.y - 18, 56, 18, 8, "#22c55e", "#0f172a", 2);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 10px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("✅ OUT!", cx, f.y - 9);
    }
  }
}

function drawWaterStream() {
  if (state !== "playing" || !player.isSpraying) return;

  const nozzleX = player.x + player.w / 2;
  const nozzleY = player.y + 24;
  const targetX = player.waterTarget ? player.waterTarget.x : nozzleX;
  const targetY = player.waterTarget ? player.waterTarget.y : nozzleY - 120;

  ctx.save();
  // Outer water jet
  ctx.beginPath();
  ctx.moveTo(nozzleX, nozzleY);
  ctx.lineTo(targetX, targetY);
  ctx.strokeStyle = "rgba(56, 189, 248, 0.75)";
  ctx.lineWidth = 12;
  ctx.lineCap = "round";
  ctx.stroke();

  // Inner bright core
  ctx.beginPath();
  ctx.moveTo(nozzleX, nozzleY);
  ctx.lineTo(targetX, targetY);
  ctx.strokeStyle = "#e0f2fe";
  ctx.lineWidth = 5;
  ctx.setLineDash([12, 8]);
  ctx.lineDashOffset = -sirenTimer * 3;
  ctx.stroke();
  ctx.setLineDash([]);

  // Splash ring at end of stream
  ctx.beginPath();
  ctx.arc(targetX, targetY, 12 + Math.sin(sirenTimer * 0.5) * 3, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(186, 230, 253, 0.7)";
  ctx.fill();
  ctx.restore();
}

function drawSwitches() {
  for (const sw of switches) {
    const cx = sw.x + sw.w / 2;
    const cy = sw.y + sw.h / 2;
    const fill = sw.activated ? "#22c55e" : "#facc15";
    drawRoundedRect(sw.x, sw.y, sw.w, sw.h, 10, fill, "#0f172a", 3);
    ctx.fillStyle = "#0f172a";
    ctx.font = "900 11px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(sw.activated ? "✅ ON" : `#${sw.seq} ${sw.kind === "barrier_gate" ? "GATE" : "GO"}`, cx, cy);
  }
}

function drawTargetMarkers() {
  if (state !== "playing") return;
  for (const f of fireTargets) {
    if (f.extinguished) continue;
    // Show an overhead target marker at the top edge for upcoming off-screen fires
    if (f.y + f.h < 0) {
      const mx = Math.max(ROAD_LEFT + 20, Math.min(ROAD_RIGHT - 20, f.x + f.w / 2));
      ctx.save();
      drawRoundedRect(mx - 22, 8, 44, 22, 8, "#ef4444", "#0f172a", 2);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 11px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("▲ 🔥", mx, 19);
      ctx.restore();
    }
  }
}

function drawParticles() {
  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, pt.life / 40);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawTutorialPrompt() {
  if (state !== "playing" || tutorialStep >= 4) return;

  const prompts = [
    "STEP 1/4: Press ◀ ▶ or A / D to STEER",
    "STEP 2/4: Press ▲ or W to ACCELERATE",
    "STEP 3/4: Press ▼ or S to BRAKE",
    "STEP 4/4: Hold SPACE near a fire to DEPLOY WATER",
  ];
  const text = prompts[tutorialStep];
  const boxW = 470;
  const boxH = 38;
  const bx = W / 2 - boxW / 2;
  const by = H - 52;

  ctx.save();
  drawRoundedRect(bx, by, boxW, boxH, 12, "rgba(15, 23, 42, 0.88)", "#facc15", 3);
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 15px 'Trebuchet MS', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, W / 2, by + boxH / 2);
  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (shakeTimer > 0) {
    const dx = (Math.random() - 0.5) * 8;
    const dy = (Math.random() - 0.5) * 8;
    ctx.translate(dx, dy);
  }
  drawEnvironment();
  drawGuidedRoute();
  drawSwitches();
  drawFireTargets();
  drawPickups();
  drawTraffic();
  drawFireTruck();
  drawWaterStream();
  drawParticles();
  drawTargetMarkers();

  // Draw floating score popups
  for (const pop of floatingPopups) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, pop.life / 18);
    ctx.font = "900 18px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#0f172a";
    ctx.strokeText(pop.text, pop.x, pop.y);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }
  ctx.restore();
  drawTutorialPrompt();

  if (feedbackTimer > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, feedbackTimer / 15);
    ctx.font = "900 28px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#0f172a";
    ctx.strokeText(feedbackText, W / 2, 90);
    ctx.fillStyle = feedbackColor;
    ctx.fillText(feedbackText, W / 2, 90);
    ctx.restore();
  }
}

function loop() {
  update();
  render();
  requestAnimationFrame(loop);
}

initBuildings();
loop();
