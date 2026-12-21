import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { scoreFromPolar } from "./rules.js";
import { createShotMask, detectImpact } from "./cv.js";

const $ = (id) => document.getElementById(id);

let supabase = null;
let currentRoom = null;
let throwsList = [];
let emptyFrame = null;
let prevShotMask = null;
let calMode = false;
let calClicks = [];
let calibration = {
  cx: 0.5,
  cy: 0.5,
  radius: 0.38
};

const video = $("video");
const overlay = $("overlay");
const octx = overlay.getContext("2d");
const work = $("workCanvas");
const wctx = work.getContext("2d", { willReadFrequently: true });

$("supabaseUrl").value = localStorage.getItem("sb_url") || "";
$("supabaseKey").value = localStorage.getItem("sb_key") || "";

function initSupabase() {
  const url = $("supabaseUrl").value.trim();
  const key = $("supabaseKey").value.trim();
  if (!url || !key) return;
  supabase = createClient(url, key);
  $("statusText").textContent = "Supabase prêt";
}
initSupabase();

$("saveConfigBtn").onclick = () => {
  localStorage.setItem("sb_url", $("supabaseUrl").value.trim());
  localStorage.setItem("sb_key", $("supabaseKey").value.trim());
  initSupabase();
};

const quickButtons = [
  { label: "MISS", score: 0 },
  { label: "S20", score: 20 }, { label: "D20", score: 40 }, { label: "T20", score: 60 },
  { label: "S19", score: 19 }, { label: "D16", score: 32 }, { label: "T19", score: 57 },
  { label: "S18", score: 18 }, { label: "D18", score: 36 }, { label: "T18", score: 54 },
  { label: "25", score: 25 },  { label: "BULL", score: 50 },
  { label: "S5", score: 5 },   { label: "S1", score: 1 },   { label: "S12", score: 12 }
];
const keypad = $("keypad");
quickButtons.forEach((b) => {
  const btn = document.createElement("button");
  btn.textContent = b.label;
  btn.className = "ghost";
  btn.onclick = () => recordThrow(b.score, b.label, null, null, true);
  keypad.appendChild(btn);
});

$("startCamBtn").onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    video.srcObject = stream;
    await video.play();
    overlay.width = video.clientWidth || 640;
    overlay.height = video.clientHeight || 480;
    drawCalibrationOverlay();
    $("statusText").textContent = "Caméra active";
  } catch (e) {
    alert("Erreur caméra : " + e.message);
  }
};

function captureFrame() {
  wctx.drawImage(video, 0, 0, work.width, work.height);
  return wctx.getImageData(0, 0, work.width, work.height);
}

$("setEmptyBtn").onclick = () => {
  if (!video.srcObject) return alert("Active d'abord la caméra.");
  emptyFrame = captureFrame();
  prevShotMask = createShotMask(work.width, work.height);
  $("calInfo").textContent = "Photo cible vide enregistrée.";
};

$("calModeBtn").onclick = () => {
  calMode = true;
  calClicks = [];
  $("calInfo").textContent = "Mode calibration : clique sur le CENTRE (Bull) puis sur le BORD extérieur.";
};

overlay.style.pointerEvents = "auto";
overlay.onclick = (e) => {
  if (!calMode) return;
  const rect = overlay.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const y = (e.clientY - rect.top) / rect.height;
  calClicks.push({ x, y });
  if (calClicks.length === 1) {
    calibration.cx = x;
    calibration.cy = y;
    $("calInfo").textContent = "Centre ok. Clique maintenant sur le bord extérieur Double.";
  } else if (calClicks.length >= 2) {
    const dx = x - calibration.cx;
    const dy = y - calibration.cy;
    calibration.radius = Math.max(0.05, Math.hypot(dx, dy));
    calMode = false;
    $("calInfo").textContent = `Calibration ok (r=${calibration.radius.toFixed(2)}).`;
  }
  drawCalibrationOverlay(null);
};

function drawCalibrationOverlay(impact = null) {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  const cx = calibration.cx * overlay.width;
  const cy = calibration.cy * overlay.height;
  const r = calibration.radius * overlay.width;

  octx.strokeStyle = "rgba(34,197,94,0.85)";
  octx.lineWidth = 2;
  octx.beginPath();
  octx.arc(cx, cy, r, 0, Math.PI * 2);
  octx.stroke();

  octx.fillStyle = "#22c55e";
  octx.beginPath();
  octx.arc(cx, cy, 4, 0, Math.PI * 2);
  octx.fill();

  if (impact) {
    octx.fillStyle = "#ef4444";
    octx.beginPath();
    octx.arc(impact.x * overlay.width, impact.y * overlay.height, 7, 0, Math.PI * 2);
    octx.fill();
  }
}

$("analyzeBtn").onclick = () => {
  if (!emptyFrame) return alert("Prends d'abord la photo de la cible vide.");
  const curr = captureFrame();
  const detection = detectImpact(emptyFrame, curr, prevShotMask, calibration);

  if (!detection) {
    alert("Aucune nouvelle fléchette détectée. Utilise la correction rapide si besoin.");
    return;
  }

  prevShotMask = detection.mask;
  const res = scoreFromPolar(detection.rNorm, detection.angleDeg);
  drawCalibrationOverlay({ x: detection.xNorm, y: detection.yNorm });
  recordThrow(res.score, res.label, detection.xNorm, detection.yNorm, false);
};

async function createOrJoin(isCreate) {
  if (!supabase) return alert("Configure d'abord URL + clé Supabase.");
  const code = $("roomCode").value.trim().toUpperCase();
  if (!code) return alert("Entre un code de salon.");

  if (isCreate) {
    const mode = Number($("gameMode").value);
    const { data, error } = await supabase
      .from("rooms")
      .insert({ code, game_mode: mode, current_turn: 0 })
      .select()
      .single();
    if (error) return alert(error.message);
    currentRoom = data;
  } else {
    const { data, error } = await supabase
      .from("rooms")
      .select()
      .eq("code", code)
      .single();
    if (error) return alert("Salon introuvable.");
    currentRoom = data;
  }

  $("statusText").textContent = `Salon ${currentRoom.code} (${currentRoom.game_mode})`;
  await loadThrows();
  subscribeRealtime();
}

$("createRoomBtn").onclick = () => createOrJoin(true);
$("joinRoomBtn").onclick = () => createOrJoin(false);

async function loadThrows() {
  const { data } = await supabase
    .from("throws")
    .select("*")
    .eq("room_id", currentRoom.id)
    .order("created_at", { ascending: true });
  throwsList = data || [];
  renderScores();
}

function subscribeRealtime() {
  supabase
    .channel("room-" + currentRoom.id)
    .on("postgres_changes", { event: "*", schema: "public", table: "throws", filter: `room_id=eq.${currentRoom.id}` }, loadThrows)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${currentRoom.id}` }, (payload) => {
      currentRoom = payload.new;
      renderScores();
    })
    .subscribe();
}

async function recordThrow(score, label, xNorm, yNorm, manualOverride) {
  $("lastDetection").textContent = `Dernier tir : ${label} (${score})`;
  if (!currentRoom || !supabase) return;

  const slot = Number($("playerSlot").value);
  const turnNumber = currentRoom.current_turn;
  const turnThrows = throwsList.filter(t => t.player_slot === slot && t.turn_number === turnNumber);
  const dartIndex = Math.min(3, turnThrows.length + 1);

  await supabase.from("throws").insert({
    room_id: currentRoom.id,
    player_slot: slot,
    turn_number: turnNumber,
    dart_index: dartIndex,
    score,
    label,
    x_norm: xNorm,
    y_norm: yNorm,
    manual_override: manualOverride
  });
}

$("nextTurnBtn").onclick = async () => {
  prevShotMask = createShotMask(work.width, work.height);
  if (!currentRoom || !supabase) return;
  const nextTurn = currentRoom.current_turn + 1;
  const nextSlot = Number($("playerSlot").value) === 0 ? 1 : 0;
  $("playerSlot").value = String(nextSlot);
  await supabase.from("rooms").update({ current_turn: nextTurn }).eq("id", currentRoom.id);
};

$("undoBtn").onclick = async () => {
  if (!currentRoom || !supabase || !throwsList.length) return;
  const last = throwsList[throwsList.length - 1];
  await supabase.from("throws").delete().eq("id", last.id);
  await loadThrows();
};

function computePlayerScore(slot) {
  const start = currentRoom?.game_mode || 501;
  let remaining = start;
  const turns = {};
  for (const t of throwsList.filter(x => x.player_slot === slot)) {
    turns[t.turn_number] = turns[t.turn_number] || [];
    turns[t.turn_number].push(t);
  }
  for (const turnKey of Object.keys(turns).sort((a, b) => Number(a) - Number(b))) {
    const sum = turns[turnKey].reduce((acc, x) => acc + x.score, 0);
    if (remaining - sum >= 0) remaining -= sum;
  }
  return { remaining, turns };
}

function renderScores() {
  const p0 = computePlayerScore(0);
  const p1 = computePlayerScore(1);
  $("p0Score").textContent = p0.remaining;
  $("p1Score").textContent = p1.remaining;

  const activeSlot = Number($("playerSlot").value);
  $("p0Box").classList.toggle("active", activeSlot === 0);
  $("p1Box").classList.toggle("active", activeSlot === 1);

  const log = $("log");
  log.innerHTML = "";
  [...throwsList].reverse().slice(0, 20).forEach((t) => {
    const div = document.createElement("div");
    div.className = "log-item";
    div.innerHTML = `<span>J${t.player_slot + 1} · Tour ${t.turn_number + 1} · Fléchette ${t.dart_index}</span><strong>${t.label} (${t.score})</strong>`;
    log.appendChild(div);
  });
}
