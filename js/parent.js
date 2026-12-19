// 부모님 메뉴: 왼쪽 위 설정 버튼을 1초 꾹 누르면 열린다 (한글 자음편·모음편 앱과 같은 방식)
const HOLD_MS = 1000;
const TIP_MS = 2000;
const INSTAGRAM = "https://www.instagram.com/alicemom80/";
const config = window.PLAYGROUND_CONFIG ?? {};
const year = config.COPYRIGHT_YEAR ?? new Date().getFullYear();
const en = document.documentElement.lang.startsWith("en");
const T = en
  ? { menu: "Parent menu", hold: "Parent menu, hold for 1 second", tip: "Please hold for 1 second", news: "News from the maker", full: "Full screen", on: "On / Off", close: "Close" }
  : { menu: "부모님 메뉴", hold: "부모님 메뉴, 1초 동안 누르고 있기", tip: "1초간 꾹 눌러주세요", news: "만든 사람 소식", full: "전체 화면", on: "켜기 / 끄기", close: "닫기" };

const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => (k in node ? (node[k] = v) : node.setAttribute(k, v)));
  node.append(...kids.filter(Boolean));
  return node;
};

const icon = el("img", { src: "images/ui/settings.webp", alt: "", draggable: false });
const button = el("button", { type: "button", className: "pbtn", ariaLabel: T.hold }, icon);
const tip = el("span", { className: "ptip", role: "status", hidden: true }, T.tip);

const instagram = el("a", { className: "ig", href: INSTAGRAM, target: "_blank", rel: "noopener noreferrer" }, el("i", { className: "igicon" }), " @alicemom80");
const fullButton = el("button", { type: "button" }, T.on);
const closeButton = el("button", { type: "button", className: "close" }, T.close);
const row = (title, control) => el("div", { className: "row" }, el("span", {}, title), el("span", { className: "ctrls" }, control));
const panel = el("div", { className: "panel", role: "dialog", ariaModal: "true", ariaLabel: T.menu },
  el("h3", {}, T.menu),
  row(T.full, fullButton),
  row(T.news, instagram),
  closeButton,
  el("div", { className: "copyright-note" }, `© ${year} alicemom80. All rights reserved.`));
const modal = el("div", { className: "modal", hidden: true }, panel);

let timer = null;
let tipTimer = null;
let held = false;
const stop = () => { clearTimeout(timer); button.classList.remove("holding"); };

button.style.setProperty("--hold-ms", `${HOLD_MS}ms`);
button.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  held = false;
  button.classList.add("holding");
  clearTimeout(timer);
  timer = setTimeout(() => { stop(); held = true; modal.hidden = false; }, HOLD_MS);
});
["pointerup", "pointerleave", "pointercancel"].forEach((name) => button.addEventListener(name, stop));
button.addEventListener("contextmenu", (event) => event.preventDefault());
button.addEventListener("click", () => {
  if (held) { held = false; return; }
  tip.hidden = false; // 톡 누르면 안내 말풍선만
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => { tip.hidden = true; }, TIP_MS);
});

closeButton.addEventListener("click", () => { modal.hidden = true; });
modal.addEventListener("click", (event) => { if (event.target === modal) modal.hidden = true; });
fullButton.addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
});

document.body.append(button, tip, modal);
