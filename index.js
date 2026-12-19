// 시작 화면: 그림 위의 눌리는 자리(.hot)가 동화 책과 카드놀이로 이어줘요.
import { isInApp, openOutside } from "./js/outside.js";

const config = window.PLAYGROUND_CONFIG ?? {};
const toast = (message) => window.alert(message);

// 카카오톡 같은 앱 안 브라우저에서는 소리가 안 나올 수 있어서, 누르면 기본 브라우저로 연다
function bindOutside(link) {
  link.addEventListener("click", (event) => {
    if (!isInApp()) return;
    event.preventDefault();
    openOutside(link.href, toast);
  });
}

document.querySelectorAll("a.hot").forEach(bindOutside);
document.getElementById("copyright").textContent =
  `© ${config.COPYRIGHT_YEAR ?? new Date().getFullYear()} alicemom80. All rights reserved.`;
