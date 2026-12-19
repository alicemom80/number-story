// 카카오톡·인스타 같은 앱 안 브라우저면 폰·태블릿의 기본 브라우저로 연다.
// 본보기: 앱/수학/코끼리-숫자놀이터/src/openOutside.js (주소를 받아서 열도록 바꿈)
const INAPP_UA = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|Line\/|DaumApps|everytimeApp/i;
const KAKAO_UA = /KAKAOTALK/i;
const OPEN_WAIT_MS = 1500;
const COPIED_TEXT = "주소를 복사했어요. 사파리나 크롬을 열고 주소창에 붙여 넣어 주세요.";
const COPY_FAIL_TEXT = "주소창을 길게 눌러 주소를 복사한 뒤, 사파리나 크롬에서 열어 주세요.";

export const isInApp = (ua = navigator.userAgent) => INAPP_UA.test(ua);

/** 기본 브라우저로 여는 주소. 자동으로 열 방법이 없으면 null */
export function outsideUrl(ua, href) {
  const page = new URL(href);
  if (KAKAO_UA.test(ua)) return `kakaotalk://web/openExternal?url=${encodeURIComponent(page.href)}`;
  if (/android/i.test(ua)) return `intent://${page.host}${page.pathname}${page.search}#Intent;scheme=https;end`;
  return null;
}

function copyByTextarea(text) {
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.append(box);
  box.select();
  box.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch (error) {
    console.warn("[outside] 주소를 복사할 수 없습니다.", error);
  }
  box.remove();
  return ok;
}

function copyAddress(href, toast) {
  const done = (ok) => toast(ok ? COPIED_TEXT : COPY_FAIL_TEXT);
  if (!navigator.clipboard?.writeText) {
    done(copyByTextarea(href));
    return;
  }
  navigator.clipboard.writeText(href).then(() => done(true), () => done(copyByTextarea(href)));
}

/** href 를 기본 브라우저로 연다. 안 되면 주소를 복사해 안내한다. */
export function openOutside(href, toast) {
  const target = outsideUrl(navigator.userAgent, href);
  if (!target) {
    copyAddress(href, toast);
    return;
  }
  location.href = target;
  setTimeout(() => {
    if (!document.hidden) copyAddress(href, toast);
  }, OPEN_WAIT_MS);
}
