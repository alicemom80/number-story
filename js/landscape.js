// 폰에서 처음 화면을 터치할 때 전체 화면으로 바꾸고 가로로 고정한다.
// (브라우저 규칙상 터치한 순간에만 가능하다. 설치한 앱이나 PC에서는 하지 않는다. 안 되는 기기는 조용히 넘어간다)
(() => {
  const isPhone = matchMedia("(pointer: coarse)").matches;
  const installed = matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches;
  const root = document.documentElement;
  if (!isPhone || installed || !root.requestFullscreen) return;

  function enter() {
    if (document.fullscreenElement) return;
    root.requestFullscreen({ navigationUI: "hide" })
      .then(() => screen.orientation?.lock?.("landscape")?.catch(() => {}))
      .catch(() => {});
  }
  // 전체 화면이 풀리면(쪽을 옮길 때 등) 다음 터치에서 다시 켠다
  document.addEventListener("pointerdown", enter, { capture: true, passive: true });
})();
