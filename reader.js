// 코끼리의 동화: books/<id>/book.json 을 읽어서 쪽마다 그림·글·음성을 보여 준다.
// 해설(narrator)은 아래 글로, 말하는 캐릭터의 말은 말풍선으로 보여 준다. 쪽은 소리가 끝나면 저절로 넘어간다.
import { isInApp, openOutside } from "./js/outside.js";

const BOOK_ID_PATTERN = /^[a-z0-9-]{1,40}$/;
const SWIPE_PX = 50;
const TOAST_MS = 6000;
const NO_AUDIO_PAUSE_MS = 900;
const AUTO_NEXT_MS = 1500; // 한 쪽을 다 읽은 뒤 다음 쪽으로 넘어가기까지 기다리는 시간
const CLIP_GAP_MS = 400; // 같은 사람이 이어서 말할 때, 줄과 줄 사이에 쉬는 시간
const SPEAKER_GAP_MS = 1000; // 말하는 사람이 바뀔 때(해설 → 동물 대사 등) 쉬는 시간
const QUOTE_START = /^[“"‘']/;
const NARRATOR = "narrator";
const LEFT_SPEAKER = "elephant"; // 위치 값이 없을 때: 이 캐릭터의 말풍선은 왼쪽, 나머지는 오른쪽 위에 나온다
const TAIL_GAP = 14; // 말풍선 꼬리 길이(px)
const BUBBLE_MARGIN = 6; // 말풍선이 그림 가장자리에서 떨어질 거리(px)
const BUBBLE_GAP = 8; // 말풍선끼리 비켜 줄 때 띄울 거리(px)
const SAME_SPOT_PCT = 6; // 꼬리 끝이 이 %보다 가까우면 같은 캐릭터로 본다
const MIN_SENTENCE_CHARS = 8; // "한 줄씩 보기"에서 이보다 짧은 조각("쭉!")은 앞 문장에 붙인다
const SILENT_MS_PER_CHAR = 140; // 소리가 없는 줄을 글자 하나당 보여 줄 시간
const SILENT_MIN_MS = 1200;
const SILENT_MAX_MS = 5200;
const config = window.PLAYGROUND_CONFIG ?? {};

const $ = (id) => document.getElementById(id);
const els = {
  start: $("start"), cover: $("cover"), title: $("title"), meta: $("meta"), startBtn: $("start-btn"),
  copyright: $("copyright"), book: $("book"), pageImg: $("page-img"), big: $("big"), lines: $("lines"),
  bubbles: $("bubbles"), stage: document.querySelector(".stage"), prev: $("prev"), next: $("next"), replay: $("replay"), pause: $("pause"), pauseIcon: $("pause-icon"), count: $("count"),
  talk: $("talk"), talkImg: $("talk-img"), talkQ: $("talk-q"), talkNext: $("talk-next"),
  end: $("end"), endImg: $("end-img"),
  error: $("error"), errorText: $("error-text"), toast: $("toast"),
};
const SCREENS = ["start", "book", "talk", "end", "error"];

const player = new Audio();
let book = null;
let base = "";
let page = 0;
let runId = 0; // 쪽을 넘기거나 다시 들으면 올려서, 앞서 돌던 읽기를 멈추게 한다
let toastTimer = 0;

function show(name) {
  SCREENS.forEach((screen) => { els[screen].hidden = screen !== name; });
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, TOAST_MS);
}

function fail(message) {
  els.errorText.textContent = message;
  show("error");
}

/* ---------- 음성 ---------- */
let paused = false; // 일시정지 중이면 소리와 글 넘어가는 시간이 모두 멈춘다
let clipPlaying = false; // 지금 소리 한 줄을 재생하는 중인지

function setPaused(value) {
  if (paused === value) return;
  paused = value;
  els.pauseIcon.src = value ? "images/ui/play.webp" : "images/ui/pause.webp";
  els.pause.setAttribute("aria-label", value ? "계속 읽기" : "일시정지");
  if (value) player.pause();
  else if (clipPlaying) player.play().catch((error) => console.warn("[reader] 소리를 이어 재생하지 못했어요.", error));
}

function stopVoice() {
  runId += 1;
  clipPlaying = false;
  setPaused(false);
  player.pause();
}

// 한 줄을 끝까지 재생한다. 파일이 없거나 안 열리면 그냥 넘어간다. 소리가 막히면 false.
function playClip(src) {
  return new Promise((resolve) => {
    const finish = (ok) => {
      clipPlaying = false;
      player.onended = null;
      player.onerror = null;
      resolve(ok);
    };
    player.onended = () => finish(true);
    player.onerror = () => finish(true);
    player.src = src;
    clipPlaying = true;
    player.play().catch((error) => {
      console.warn("[reader] 소리를 재생하지 못했어요.", error);
      finish(error?.name !== "NotAllowedError");
    });
  });
}

// 기다리는 시간은 일시정지 중에는 흐르지 않는다
const SLEEP_TICK_MS = 100;
async function sleep(ms) {
  for (let left = ms; left > 0; ) {
    await new Promise((resolve) => setTimeout(resolve, SLEEP_TICK_MS));
    if (!paused) left -= SLEEP_TICK_MS;
  }
}

/* ---------- 글·말풍선 ---------- */
const quoted = (clip) => (clip.speaker === NARRATOR || QUOTE_START.test(clip.text) ? clip.text : `“${clip.text}”`);
const speakerClass = (clip) => (/^[a-z0-9-]+$/.test(clip.speaker) ? clip.speaker : "etc");

function markNow(index) {
  [...els.lines.children].forEach((line) => {
    const isNow = Number(line.dataset.index) === index;
    line.classList.toggle("line--now", isNow);
    if (isNow) line.scrollIntoView({ block: "nearest" });
  });
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

// 이 쪽에 떠 있는 말풍선들 {index, el, at, rect}. 순서대로 하나씩 생기고, 쪽을 넘길 때까지 남는다.
let bubbles = [];

// fromIndex번 줄부터의 말풍선을 치운다 (다시 듣기·쪽 넘기기)
function clearBubbles(fromIndex = 0) {
  bubbles = bubbles.filter((bubble) => {
    if (bubble.index < fromIndex) return true;
    bubble.el.remove();
    return false;
  });
}

function removeBubble(index) {
  bubbles = bubbles.filter((bubble) => {
    if (bubble.index !== index) return true;
    bubble.el.remove();
    return false;
  });
}

const touches = (a, b) => a.left < b.left + b.width && a.left + a.width > b.left
  && a.top < b.top + b.height && a.top + a.height > b.top;

// 앞에 놓인 말풍선과 겹치면, 꼬리가 아직 캐릭터를 가리킬 수 있는 쪽으로 조금 비켜 준다.
function nudgeApart(box, others, bounds, anchor, tail) {
  const { width, height } = box;
  let { left, top } = box;
  const fits = (l, t) => l >= bounds.left && t >= bounds.top && l + width <= bounds.right && t + height <= bounds.bottom;
  const reaches = (l, t) => (tail === "down" || tail === "up"
    ? anchor.x >= l + 24 && anchor.x <= l + width - 24
    : anchor.y >= t + 20 && anchor.y <= t + height - 20);
  others.forEach((other) => {
    if (!touches({ left, top, width, height }, other)) return;
    // 머리 위(down)는 옆이나 위로, 옆(left·right)은 위아래로만 비킨다. 캐릭터를 가리거나 꼬리가 캐릭터를 놓치는 자리는 쓰지 않는다.
    const sideways = tail === "down" || tail === "up"
      ? [other.left - BUBBLE_GAP - width, other.left + other.width + BUBBLE_GAP].map((l) => [l, top])
      : [];
    const upDown = [other.top - BUBBLE_GAP - height, other.top + other.height + BUBBLE_GAP]
      .filter((t) => tail === "down" ? t < top : tail === "up" ? t > top : true)
      .map((t) => [left, t]);
    const distance = ([l, t]) => Math.abs(l - left) + Math.abs(t - top);
    const [best] = [...sideways, ...upDown]
      .filter(([l, t]) => fits(l, t) && reaches(l, t))
      .sort((a, b) => distance(a) - distance(b));
    if (best) [left, top] = best;
  });
  return { left, top };
}

// 말풍선 위치: 그림 크기에 대한 %. x·y는 꼬리 끝(캐릭터를 가리키는 점)이고,
// tail이 down이면 그 위에, left면 오른쪽에, right면 왼쪽에 말풍선이 놓인다.
function placeBubble(entry, others) {
  const { el, at } = entry;
  const stage = els.stage.getBoundingClientRect();
  const img = els.pageImg.getBoundingClientRect();
  const imgLeft = img.left - stage.left;
  const imgTop = img.top - stage.top;
  const anchor = { x: imgLeft + (at.x / 100) * img.width, y: imgTop + (at.y / 100) * img.height };
  const tail = at.tail ?? "down";

  el.style.left = "0px"; // 먼저 구석에 두고 크기를 잰다
  el.style.top = "0px";
  const { width, height } = el.getBoundingClientRect();
  let left = anchor.x - width / 2;
  let top = anchor.y - height - TAIL_GAP;
  if (tail === "up") top = anchor.y + TAIL_GAP;
  if (tail === "left") { left = anchor.x + TAIL_GAP; top = anchor.y - height / 2; }
  if (tail === "right") { left = anchor.x - width - TAIL_GAP; top = anchor.y - height / 2; }
  const bounds = {
    left: imgLeft + BUBBLE_MARGIN, top: imgTop + BUBBLE_MARGIN,
    right: imgLeft + img.width - BUBBLE_MARGIN, bottom: imgTop + img.height - BUBBLE_MARGIN,
  };
  left = clamp(left, bounds.left, bounds.right - width);
  top = clamp(top, bounds.top, bounds.bottom - height);
  ({ left, top } = nudgeApart({ left, top, width, height }, others, bounds, anchor, tail));
  const tailPos = tail === "down" || tail === "up" ? clamp(anchor.x - left, 24, width - 24) : clamp(anchor.y - top, 20, height - 20);

  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.style.setProperty("--tail", `${tailPos}px`);
  el.style.visibility = "visible";
  entry.rect = { left, top, width, height };
}

// 위치 값이 있는 말풍선을 생긴 순서대로 다시 놓는다 (새로 생겼을 때, 창 크기가 바뀔 때)
function placeAllBubbles() {
  const done = [];
  bubbles.filter((bubble) => bubble.at).forEach((bubble) => {
    placeBubble(bubble, done);
    done.push(bubble.rect);
  });
}

// 글이 여러 줄로 넘어가면 문장이 끝나는 곳에서 줄을 바꿔, 어색하게 한두 글자만 아랫줄에 남지 않게 한다.
// 한 줄에 들어가는 글은 그대로 둔다. (화면에 붙인 뒤에 불러야 줄 수를 잴 수 있다)
function lineCount(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top / 4))).size;
}

function breakAtSentences(el) {
  const text = el.textContent;
  if (lineCount(el) < 2 || !/[.!?]\s+\S/.test(text)) return;
  el.textContent = text.replace(/([.!?]['"’”]?)\s+(?=\S)/g, "$1\n");
}

function showBubble(clip, index) {
  const tallSpeakers = new Set(["big", "giraffe", "brachio", "ptera", "trex"]);
  const at = clip.bubble ?? {
    x: clip.speaker === "elephant" ? 24 : 76,
    y: tallSpeakers.has(clip.speaker) ? 46 : 66,
    tail: "down",
  };
  // 같은 캐릭터(거의 같은 자리)가 다시 말하면, 그 캐릭터의 앞 말풍선은 새 말로 바꾼다
  bubbles = bubbles.filter((bubble) => {
    const same = at && bubble.at
      && Math.abs(bubble.at.x - at.x) < SAME_SPOT_PCT && Math.abs(bubble.at.y - at.y) < SAME_SPOT_PCT;
    if (same) bubble.el.remove();
    return !same;
  });
  const side = clip.speaker === LEFT_SPEAKER ? "bubble--left" : "bubble--right";
  const sameSide = bubbles.filter((bubble) => !bubble.at && bubble.el.classList.contains(side)).length;
  const el = document.createElement("p");
  const place = at ? `bubble--placed bubble--tail-${at.tail ?? "down"}` : side;
  el.className = `bubble ${place} line--${speakerClass(clip)}`;
  el.textContent = quoted(clip);
  if (!at && sameSide) el.style.top = `${8 + sameSide * 22}%`; // 위치 값이 없으면 같은 쪽 구석에 아래로 쌓는다
  els.bubbles.append(el);
  breakAtSentences(el);
  bubbles.push({ index, el, at, rect: null });
  if (!at) return;
  if (els.pageImg.complete) placeAllBubbles();
  else els.pageImg.addEventListener("load", placeAllBubbles, { once: true });
}

// 지금 소리 나는 줄을 보여 준다: 해설은 아래 글에 표시, 말은 말풍선으로 하나씩 더해 간다
function showClip(clips, index) {
  const clip = clips[index];
  if (clip.speaker === NARRATOR) {
    showCaption(clip.text, index);
  } else {
    markNow(-1);
    showBubble(clip, index);
  }
}

/* ---------- 한 줄씩 보기: book.json에 "captions": "one" 이 있는 책만 ---------- */
const isSingle = () => book?.captions === "one";

// 해설을 문장 단위로 나눈다. 너무 짧은 조각("쭉!")은 앞 문장에 붙인다.
function splitSentences(text) {
  const pieces = (text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]).map((piece) => piece.trim()).filter(Boolean);
  const merged = pieces.reduce((acc, piece) => {
    if (acc.length && piece.length < MIN_SENTENCE_CHARS) acc[acc.length - 1] += ` ${piece}`;
    else acc.push(piece);
    return acc;
  }, []);
  // 맨 앞 조각이 짧으면("그때, 휘익!") 뒤 문장과 합친다
  if (merged.length > 1 && merged[0].length < MIN_SENTENCE_CHARS) merged.splice(0, 2, `${merged[0]} ${merged[1]}`);
  return merged;
}

const silentMs = (text) => clamp(text.length * SILENT_MS_PER_CHAR, SILENT_MIN_MS, SILENT_MAX_MS);

function showCaption(text, index) {
  text = text.trim().replace(/^[“"‘]/u, "").replace(/[”"’]$/u, "");
  els.lines.replaceChildren(createLine({ speaker: NARRATOR, text }, index));
  els.lines.hidden = false;
  breakAtSentences(els.lines.firstElementChild);
}

// 한 번에 한 줄만 또렷하게: 새 줄이 나오면 앞의 말풍선은 작고 흐리게 줄인다.
// 해설이면 아래 자막에, 말이면 말풍선에 보여 준다.
function showClipOne(clips, index, text) {
  bubbles.forEach((bubble) => bubble.el.classList.add("bubble--old"));
  const clip = clips[index];
  if (clip.speaker === NARRATOR) {
    showCaption(text, index);
  } else {
    els.lines.hidden = true;
    showBubble(clip, index);
  }
}

// 소리가 없는 줄은 글 길이만큼 보여 준다
async function playSilent(clips, index, parts, mine) {
  for (const part of parts) {
    showClipOne(clips, index, part);
    await sleep(silentMs(part));
    if (mine !== runId) return false;
  }
  return true;
}

// 소리가 있는 줄은 문장을 글자 수 비율로 소리에 맞춰 바꿔 보여 준다
async function playSynced(clips, index, parts, mine) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  let shown = 0;
  showClipOne(clips, index, parts[0]);
  player.ontimeupdate = () => {
    if (mine !== runId || parts.length < 2 || !player.duration) return;
    const fraction = player.currentTime / player.duration;
    let sum = 0;
    const found = parts.findIndex((part) => { sum += part.length / total; return fraction < sum; });
    const target = found === -1 ? parts.length - 1 : found;
    if (target !== shown) { shown = target; showClipOne(clips, index, parts[target]); }
  };
  const ok = await playClip(`${base}${clips[index].audio}`);
  player.ontimeupdate = null;
  return ok;
}

// 줄이 끝난 뒤 다음 줄이 나오기 전에 쉬는 시간 (마지막 줄이면 0). 사람이 바뀌면 더 길게 쉰다
function gapAfter(clips, index) {
  const next = clips[index + 1];
  if (!next) return 0;
  return next.speaker === clips[index].speaker ? CLIP_GAP_MS : SPEAKER_GAP_MS;
}

async function playOneByOne(clips, start, mine) {
  for (let i = start; i < clips.length; i += 1) {
    const clip = clips[i];
    const parts = clip.speaker === NARRATOR ? splitSentences(clip.text) : [clip.text];
    const ok = clip.audio ? await playSynced(clips, i, parts, mine) : await playSilent(clips, i, parts, mine);
    if (mine !== runId) return false;
    if (!ok) {
      toast("'다시 듣기'를 눌러 주세요.");
      return false;
    }
    if (clips[i].speaker !== NARRATOR) removeBubble(i);
    await sleep(gapAfter(clips, i));
    if (mine !== runId) return false;
  }
  return true;
}

// 기본 방식: 해설은 아래에 모두 쌓아 두고 지금 읽는 줄을 표시, 말풍선은 하나씩 더해 간다
async function playAll(clips, start, mine) {
  for (let i = start; i < clips.length; i += 1) {
    showClip(clips, i);
    const audio = clips[i].audio;
    const ok = audio ? await playClip(`${base}${audio}`) : (await sleep(NO_AUDIO_PAUSE_MS), true);
    if (mine !== runId) return false;
    if (!ok) {
      toast("'다시 듣기'를 눌러 주세요.");
      return false;
    }
    if (clips[i].speaker !== NARRATOR) removeBubble(i);
    await sleep(gapAfter(clips, i));
    if (mine !== runId) return false;
  }
  return true;
}

async function playFrom(start) {
  stopVoice();
  const mine = runId;
  const { clips } = book.pages[page];
  clearBubbles(start);
  const finished = isSingle() ? await playOneByOne(clips, start, mine) : await playAll(clips, start, mine);
  if (!finished) return;
  markNow(-1);
  await sleep(AUTO_NEXT_MS);
  if (mine === runId) goTo(page + 1);
}

/* ---------- 쪽 그리기 ---------- */
function createLine(clip, index) {
  const line = document.createElement("p");
  line.className = `line line--${speakerClass(clip)}`;
  line.dataset.index = String(index);
  line.textContent = quoted(clip);
  line.tabIndex = 0;
  line.setAttribute("role", "button");
  const play = () => playFrom(index);
  line.addEventListener("click", play);
  line.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); play(); }
  });
  return line;
}

function drawPage() {
  const current = book.pages[page];
  els.pageImg.src = `${base}${current.image}`;
  els.pageImg.alt = `${book.title} ${page + 1}쪽`;
  els.big.hidden = !current.big;
  els.big.textContent = current.big ?? "";
  if (isSingle()) {
    els.lines.replaceChildren(); // 한 줄씩 보기: 읽을 때 한 문장씩 채운다
    els.lines.hidden = true;
  } else {
    els.lines.replaceChildren();
    els.lines.hidden = true;
  }
  clearBubbles();
  els.count.textContent = `${page + 1} / ${book.pages.length}`;
  els.prev.disabled = page === 0;
  const upcoming = book.pages[page + 1];
  if (upcoming) new Image().src = `${base}${upcoming.image}`;
  const url = new URL(location.href);
  url.searchParams.set("page", String(page + 1));
  history.replaceState(null, "", url);
}

function goTo(next) {
  stopVoice();
  if (next >= book.pages.length) { if (hasTalk()) showTalk(0); else showEnd(); return; }
  page = Math.max(0, next);
  show("book");
  drawPage();
  playFrom(0);
}

/* ---------- 엄마와 이야기해요: book.json의 talk [{ text, page }] ---------- */
const hasTalk = () => Array.isArray(book.talk) && book.talk.some((item) => typeof item?.text === "string");
let talkIndex = 0;

function showTalk(index) {
  const items = book.talk.filter((item) => typeof item?.text === "string");
  if (index >= items.length) { showEnd(); return; }
  talkIndex = index;
  const item = items[index];
  const shown = book.pages[Number(item.page) - 1] ?? book.pages[book.pages.length - 1];
  els.talkImg.src = `${base}${shown.image}`;
  els.talkQ.textContent = item.text;
  show("talk");
}

function showEnd() {
  els.endImg.src = `${base}${book.pages[book.pages.length - 1].image}`;
  show("end");
}

/* ---------- 시작 ---------- */
function onStart() {
  // 카카오톡 같은 앱 안 브라우저에서는 소리가 안 나올 수 있어서 기본 브라우저로 연다
  if (isInApp()) { openOutside(location.href, toast); return; }
  goTo(page);
}

function setupControls() {
  // 모바일 기기 뒤로가기는 이전에 열었던 동화 쪽 대신 책 시작 화면으로 돌아간다.
  const startUrl = location.href;
  history.pushState({ storyBackGuard: true }, "", startUrl);
  window.addEventListener("popstate", () => {
    stopVoice();
    show("start");
    history.pushState({ storyBackGuard: true }, "", startUrl);
  });
  els.startBtn.addEventListener("click", onStart);
  els.prev.addEventListener("click", () => goTo(page - 1));
  els.next.addEventListener("click", () => goTo(page + 1));
  els.replay.addEventListener("click", () => playFrom(0));
  els.pause.addEventListener("click", () => setPaused(!paused));
  els.talkNext.addEventListener("click", () => showTalk(talkIndex + 1));

  document.addEventListener("keydown", (event) => {
    if (els.book.hidden) return;
    if (event.key === "ArrowLeft") goTo(page - 1);
    if (event.key === "ArrowRight") goTo(page + 1);
    if (event.key === "p" || event.key === "P") setPaused(!paused);
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopVoice(); });
  window.addEventListener("resize", placeAllBubbles);

  let startX = null;
  els.book.addEventListener("touchstart", (event) => { startX = event.touches[0].clientX; }, { passive: true });
  els.book.addEventListener("touchend", (event) => {
    if (startX === null) return;
    const dx = event.changedTouches[0].clientX - startX;
    startX = null;
    if (Math.abs(dx) < SWIPE_PX) return;
    goTo(dx < 0 ? page + 1 : page - 1);
  }, { passive: true });
}

function isValidBook(data) {
  return Array.isArray(data?.pages) && data.pages.length > 0
    && data.pages.every((p) => typeof p.image === "string" && Array.isArray(p.clips));
}

async function start() {
  const params = new URLSearchParams(location.search);
  const id = params.get("book") ?? "";
  if (!BOOK_ID_PATTERN.test(id)) { fail("어느 동화인지 알 수 없어요."); return; }
  base = `books/${id}/`;

  try {
    const response = await fetch(`${base}book.json`, { cache: "no-cache" });
    if (!response.ok) throw new Error(`동화 응답 ${response.status}`);
    const data = await response.json();
    if (!isValidBook(data)) throw new Error("동화 파일 모양이 달라요");
    book = data;
  } catch (error) {
    console.warn("[reader] 동화를 불러오지 못했어요.", error);
    fail("동화를 불러오지 못했어요. 인터넷을 확인하고 다시 열어 주세요.");
    return;
  }

  const wanted = Number.parseInt(params.get("page") ?? "1", 10);
  page = Number.isFinite(wanted) ? Math.min(Math.max(wanted, 1), book.pages.length) - 1 : 0;

  document.title = `${book.title} · 숫자 동화`;
  els.title.textContent = book.title;
  els.meta.textContent = [book.series, book.ages].filter(Boolean).join(" · ");
  els.cover.src = `${base}${book.cover || book.pages[0].image}`;
  els.copyright.textContent = `© ${config.COPYRIGHT_YEAR ?? new Date().getFullYear()} alicemom80. All rights reserved.`;
  setupControls();
  // 동화를 고르면 중간 화면 없이 바로 읽기 시작. 앱 안 브라우저일 때만 시작 화면(버튼)을 보여 준다
  if (isInApp()) show("start"); else goTo(page);
}

start();
