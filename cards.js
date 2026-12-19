// 숫자 카드놀이: 카드 묶음이 둘(숫자 카드, 기호 카드)이고, 열리면 합쳐서 바로 시작해요. 순서는 섞여요.
//   숫자 카드(1~10): 그림(수량) → 숫자 큰 글자 → 한글 숫자
//   기호 카드(＋ － ＝ ＞ ＜): 그림(식) → 기호 큰 글자 → 기호 이름
// 공용 모듈 cardplay.js(공용/카드놀이의 복사본)를 써요. 읽는 말은 모두 한글이에요(개수는 하나·둘·셋).
// 지금 소리는 브라우저 기본 음성이에요. 녹음 파일(mp3)이 생기면 speak() 만 바꾸면 돼요.
import { isInApp, openOutside } from "./js/outside.js";

const SPEECH_LANG = "ko-KR";
const SPEECH_RATE = 0.85;   // 아이가 따라 하기 쉽게 조금 천천히
const config = window.PLAYGROUND_CONFIG ?? {};
const ITEM_DIR = "images/items/";

const COUNT_WORDS = ["하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"]; // 개수를 셀 때
const COUNTER_WORDS = ["한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"]; // "○ 개" 앞에 올 때

// 숫자마다 다른 물건 (key: images/items/<key>.webp, subject: 이름+이/가)
const NUMBER_ITEMS = [
  { key: "apple", subject: "사과가" },
  { key: "banana", subject: "바나나가" },
  { key: "strawberry", subject: "딸기가" },
  { key: "tangerine", subject: "귤이" },
  { key: "cookie", subject: "쿠키가" },
  { key: "candy", subject: "사탕이" },
  { key: "carrot", subject: "당근이" },
  { key: "egg", subject: "달걀이" },
  { key: "lemon", subject: "레몬이" },
  { key: "star", subject: "별이" },
];

// 하나, 둘, 셋! 딸기가 세 개!
const countLine = (n, subject) =>
  `${COUNT_WORDS.slice(0, n).join(", ")}! ${subject} ${COUNTER_WORDS[n - 1]} 개!`;

const numberCards = NUMBER_ITEMS.map((item, index) => {
  const n = index + 1;
  return {
    id: `n${n}`,
    meta: "숫자 카드",
    steps: [
      { type: "row", parts: [{ src: `${ITEM_DIR}${item.key}.webp`, count: n }], say: countLine(n, item.subject) },
      { type: "text", text: String(n), say: COUNT_WORDS[index], tone: 1 },
      { type: "text", text: COUNT_WORDS[index], say: COUNT_WORDS[index], tone: 2 },
    ],
  };
});

// 기호 카드: 사과로 식을 보여 줘요
const APPLE = `${ITEM_DIR}apple.webp`;
const apples = (count) => ({ src: APPLE, count });
const SYMBOLS = [
  { id: "plus", glyph: "+", name: "더하기", parts: [apples(2), { text: "+" }, apples(1), { text: "=" }, apples(3)],
    say: "사과 두 개 더하기 사과 한 개는 사과 세 개!" },
  { id: "minus", glyph: "−", name: "빼기", parts: [apples(3), { text: "−" }, apples(1), { text: "=" }, apples(2)],
    say: "사과 세 개 빼기 사과 한 개는 사과 두 개!" },
  { id: "equal", glyph: "=", name: "같아요", parts: [apples(2), { text: "=" }, apples(2)],
    say: "사과 두 개와 사과 두 개는 같아요!" },
  { id: "greater", glyph: ">", name: "커요", parts: [apples(3), { text: ">" }, apples(1)],
    say: "사과 세 개는 사과 한 개보다 커요!" },
  { id: "less", glyph: "<", name: "작아요", parts: [apples(1), { text: "<" }, apples(3)],
    say: "사과 한 개는 사과 세 개보다 작아요!" },
];

const symbolCards = SYMBOLS.map((s) => ({
  id: s.id,
  meta: "기호 카드",
  steps: [
    { type: "row", parts: s.parts, say: s.say },
    { type: "text", text: s.glyph, say: s.name, tone: 1 },
    { type: "text", text: s.name, say: s.name, tone: 2 },
  ],
}));

// 숫자 카드와 기호 카드를 합쳐서 섞어 보여 줘요
const cards = [...numberCards, ...symbolCards];

let koreanVoice = null;
function pickVoice() {
  if (!("speechSynthesis" in window)) return;
  koreanVoice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").toLowerCase().startsWith("ko")) ?? null;
}
pickVoice();
if ("speechSynthesis" in window) speechSynthesis.addEventListener("voiceschanged", pickVoice);

function speak(text) {
  if (!("speechSynthesis" in window) || !text) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = SPEECH_LANG;
  utterance.rate = SPEECH_RATE;
  if (koreanVoice) utterance.voice = koreanVoice;
  speechSynthesis.speak(utterance);
}
const stopSpeech = () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); };

function homeButton() {
  const bar = document.createElement("div");
  bar.className = "cards__bar";
  const link = document.createElement("a");
  link.className = "btn";
  link.href = "index.html";
  link.setAttribute("aria-label", "처음으로");
  link.textContent = "🏠";
  link.addEventListener("click", stopSpeech);
  bar.append(link);
  return bar;
}

function play() {
  const root = document.getElementById("cardplay");
  document.getElementById("cards-start").hidden = true;
  root.hidden = false;
  window.CardPlay.start({
    root,
    cards,
    speak,
    stopSpeech,
    header: homeButton(),
    shuffle: true,   // 열 때마다 순서가 달라져요
    onExit: () => { location.href = "index.html"; },
    labels: { exit: "🏠 처음으로" },
  });
}

document.getElementById("copyright").textContent =
  `© ${config.COPYRIGHT_YEAR ?? new Date().getFullYear()} alicemom80. All rights reserved.`;

// 열리면 바로 시작한다. 카카오톡 같은 앱 안 브라우저에서는 소리가 안 나올 수 있어서,
// 그때만 시작 화면을 보여 주고 누르면 기본 브라우저로 연다
if (isInApp()) {
  document.getElementById("cards-start").hidden = false;
  document.getElementById("cards-go").addEventListener("click", () => {
    openOutside(location.href, (message) => window.alert(message));
  });
} else {
  play();
}
