(() => {
  const HIDE_MS = 2000;
  let timer = 0;
  const activePointers = new Set();
  const reveal = () => {
    document.body.classList.remove("controls-idle");
    clearTimeout(timer);
  };
  const hideSoon = () => {
    clearTimeout(timer);
    if (activePointers.size) return;
    timer = setTimeout(() => document.body.classList.add("controls-idle"), HIDE_MS);
  };

  document.addEventListener("pointerdown", (event) => {
    activePointers.add(event.pointerId);
    reveal();
  }, { capture: true, passive: true });
  const finishPointer = (event) => {
    activePointers.delete(event.pointerId);
    hideSoon();
  };
  document.addEventListener("pointerup", finishPointer, { capture: true, passive: true });
  document.addEventListener("pointercancel", finishPointer, { capture: true, passive: true });
  document.addEventListener("keydown", () => { reveal(); hideSoon(); }, { capture: true });
  document.addEventListener("focusin", () => { reveal(); hideSoon(); }, { capture: true });

  // Start hidden; a touch reveals the controls temporarily.
  document.body.classList.add("controls-idle");
})();
