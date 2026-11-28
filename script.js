// STICK vs ZOMBIES - すべてテキストで表示する棒人間シューティング
// 画像は使わず、キャラクター・弾・地面はすべて文字で描く

const stage = document.getElementById("stage");
const hud = document.getElementById("hud");
const ground = document.getElementById("ground");
const gameoverEl = document.getElementById("gameover");

// 棒人間のポーズ (3行のテキスト)
// 初期の棒人間 (この3ポーズを基準に全パーツをそろえる)
// 通常時:        射撃時は撃つ側の腕だけを ￣ に変える
//   O              O  (右撃ち)     O  (左撃ち)
//  /|\            /|￣            ￣|\
//  / \            / \            / \
const POSE_NORMAL = " O\n/|\\\n/ \\";
// プレイヤーは頭・腕・脚を1行ずつ分けて描き、腕の行だけを差し替える。
// 頭と脚の行は一切触らないので、撃っても頭と脚は動かない
const ROW_HEAD = " O";
const ROW_LEGS = "/ \\";
const ARM_NORMAL = "/|\\";
const ARM_RIGHT = "/|￣";
const ARM_LEFT = "￣|\\";

const ACTOR_BOTTOM = 8; // 地面 (一番低い位置) の上に足元を合わせる
const PLAYER_SPEED = 340; // px / 秒
const BULLET_SPEED = 760; // px / 秒

let state = "playing"; // playing | over
let player = null;
let playerX = 0;
let facing = 1; // 向いている方向: 1 = 右, -1 = 左
let shootPoseUntil = 0;
let zombies = []; // { el, x, speed }
let bullets = []; // { el, x, dir }
let kills = 0;
let elapsed = 0;
let spawnTimer = 0;
let lastTime = null;

const keys = new Set();

function stageWidth() {
  return stage.clientWidth;
}

function drawGround() {
  // 文字が余るくらい多めに並べ、はみ出しは hidden で切る = 端から端まで届く
  ground.textContent = "-".repeat(Math.ceil(stageWidth() / 6) + 4);
}

function makeActor() {
  const el = document.createElement("pre");
  el.className = "actor";
  el.textContent = POSE_NORMAL;
  el.style.bottom = ACTOR_BOTTOM + "px";
  stage.appendChild(el);
  return el;
}

function makePlayer() {
  const el = document.createElement("div");
  el.className = "actor";
  el.id = "player";
  el.style.bottom = ACTOR_BOTTOM + "px";
  const head = document.createElement("pre");
  head.className = "prow";
  head.textContent = ROW_HEAD;
  const arm = document.createElement("pre");
  arm.className = "prow";
  arm.textContent = ARM_NORMAL;
  const legs = document.createElement("pre");
  legs.className = "prow";
  legs.textContent = ROW_LEGS;
  el.append(head, arm, legs);
  stage.appendChild(el);
  return { el, arm };
}

function placeActor(el, centerX) {
  el.style.left = centerX - 20 + "px";
}

// 左撃ちで胴体がズレる量を、実際の描画位置から測る。
// 腕の行 "/|\" と "￣|\" で、胴体 | の描画位置 (左端からの距離) を比べた差がズレ量。
// フォント環境で変わるため、固定値ではなくブラウザ上で実際に測って決める
let armShiftPx = 0;

function measureTorsoOffset(text) {
  const m = document.createElement("pre");
  m.className = "actor";
  m.style.cssText =
    "position:absolute;visibility:hidden;width:auto;left:0;top:0;";
  m.textContent = text;
  document.body.appendChild(m);
  const node = m.firstChild;
  const idx = text.indexOf("|");
  const range = document.createRange();
  range.setStart(node, idx);
  range.setEnd(node, idx + 1);
  const offset = range.getBoundingClientRect().x - m.getBoundingClientRect().x;
  m.remove();
  return offset;
}

function computeArmShift() {
  armShiftPx = Math.max(
    0,
    measureTorsoOffset(ARM_LEFT) - measureTorsoOffset(ARM_NORMAL)
  );
}

function setPlayerPose() {
  if (!player) return;
  if (Date.now() < shootPoseUntil) {
    player.arm.textContent = facing > 0 ? ARM_RIGHT : ARM_LEFT;
    // 左撃ちは腕の行だけをズレ量分左へ戻す。頭・脚・胴体の位置は変わらない
    player.arm.style.marginLeft = facing < 0 ? -armShiftPx + "px" : "0px";
  } else {
    player.arm.textContent = ARM_NORMAL;
    player.arm.style.marginLeft = "0px";
  }
}

function startGame() {
  zombies.forEach((z) => z.el.remove());
  bullets.forEach((b) => b.el.remove());
  zombies = [];
  bullets = [];
  if (player) player.el.remove();

  kills = 0;
  elapsed = 0;
  spawnTimer = 0.6;
  facing = 1;
  shootPoseUntil = 0;
  hud.textContent = "KILLS: 0";

  playerX = stageWidth() / 2;
  player = makePlayer();
  placeActor(player.el, playerX);

  gameoverEl.classList.add("hidden");
  state = "playing";
}

function gameOver() {
  state = "over";
  gameoverEl.classList.remove("hidden");
}

function spawnZombie() {
  const fromLeft = Math.random() < 0.5;
  const el = makeActor();
  const x = fromLeft ? -16 : stageWidth() + 16;
  const speed = Math.min(150, 60 + elapsed * 1.2) + Math.random() * 30;
  zombies.push({ el, x, speed });
  placeActor(el, x);
}

// スペースキー1回につき1発だけ、向いている方向へ矢印の弾を撃つ
function shoot() {
  const el = document.createElement("span");
  el.className = "bullet";
  el.textContent = facing > 0 ? "=>" : "<=";
  el.style.bottom = ACTOR_BOTTOM + 34 + "px";
  stage.appendChild(el);
  const x = playerX + facing * 28;
  bullets.push({ el, x, dir: facing });
  el.style.left = x - 12 + "px";
  shootPoseUntil = Date.now() + 180;
  setPlayerPose();
}

function update(dt) {
  if (state !== "playing") return;
  elapsed += dt;

  // 移動: ← → / A D (移動した方向が「向き」になる)
  let move = 0;
  if (keys.has("arrowleft") || keys.has("a")) move -= 1;
  if (keys.has("arrowright") || keys.has("d")) move += 1;
  if (move !== 0) facing = move;
  playerX += move * PLAYER_SPEED * dt;
  playerX = Math.max(22, Math.min(stageWidth() - 22, playerX));
  placeActor(player.el, playerX);
  setPlayerPose();

  // ゾンビ出現: 時間が経つほど間隔が短くなる
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnZombie();
    spawnTimer = Math.max(0.55, 1.4 - elapsed * 0.012);
  }

  // ゾンビ移動: プレイヤーに向かって歩く
  for (const z of zombies) {
    z.x += Math.sign(playerX - z.x) * z.speed * dt;
    placeActor(z.el, z.x);
  }

  // 弾の移動
  for (const b of bullets) {
    b.x += b.dir * BULLET_SPEED * dt;
    b.el.style.left = b.x - 12 + "px";
  }
  bullets = bullets.filter((b) => {
    const out = b.x < -30 || b.x > stageWidth() + 30;
    if (out) b.el.remove();
    return !out;
  });

  // 当たり判定: 弾とゾンビ
  for (const b of [...bullets]) {
    const hit = zombies.find((z) => Math.abs(z.x - b.x) < 26);
    if (hit) {
      hit.el.remove();
      zombies = zombies.filter((z) => z !== hit);
      b.el.remove();
      bullets = bullets.filter((x) => x !== b);
      kills++;
      hud.textContent = "KILLS: " + kills;
    }
  }

  // 当たり判定: ゾンビに触れたら即死
  if (zombies.some((z) => Math.abs(z.x - playerX) < 28)) {
    gameOver();
  }
}

function loop(timestamp) {
  if (lastTime === null) lastTime = timestamp;
  const dt = Math.min(0.033, (timestamp - lastTime) / 1000);
  lastTime = timestamp;
  update(dt);
  requestAnimationFrame(loop);
}

document.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  if (["arrowleft", "arrowright", "a", "d", " "].includes(key)) {
    e.preventDefault();
  }
  keys.add(key);

  // スペースは攻撃のみ (リトライはしない)
  if (key === " ") {
    if (state === "playing" && !e.repeat) shoot();
  }
  // リトライは R キーのみ
  if (key === "r" && state === "over") startGame();
});

document.addEventListener("keyup", (e) => {
  keys.delete(e.key.toLowerCase());
});

window.addEventListener("resize", drawGround);

drawGround();
computeArmShift();
if (document.fonts && document.fonts.ready) {
  // フォントの読み込みが終わったら測り直す (読み込み前後で幅が変わるため)
  document.fonts.ready.then(computeArmShift);
}
startGame();
requestAnimationFrame(loop);
