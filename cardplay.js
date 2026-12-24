// 공용 단어 카드놀이 (부모님과 함께)
// 영어 앱 4종의 js/cardplay.js 를 어느 앱에서나 쓸 수 있게 만든 것이에요. 앱 쪽 도구(A.speak 등)에 기대지 않아요.
//
// 쓰는 법:
//   CardPlay.start({
//     root: 화면을 그릴 요소,
//     cards: [{ id, meta: '위쪽 작은 글자', steps: [
//        { type: 'image', src: '그림 주소', alt: '설명', say: 읽을 말 },
//        { type: 'text',  text: '큰 글자',  say: 읽을 말, tone: 1 }   // tone: 글자 색 번호(없으면 기본)
//     ] }],
//     speak: (읽을 말) => {...},        // 앱이 읽는 방법을 정해요. 읽을 말은 앱 마음대로(글자, 파일 이름 등)
//     stopSpeech: () => {...},
//     onExit: () => {...},               // '홈으로' 를 눌렀을 때
//     header: 위쪽에 붙일 요소(선택), shuffle: true, labels: {...}(선택)
//   });
// 카드마다 화면 수(steps)가 달라도 돼요. 별·스티커는 없어요.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CardPlay = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const TAP_MAX_PX = 7;         // 이보다 덜 움직이면 '누르기'
  const SWIPE_MIN_PX = 24;       // 이만큼 이상 밀어야 넘어간다
  const SWIPE_FRACTION = 0.04;    // 또는 화면 폭의 이 비율
  const FLICK_MIN_PX = 10;       // 짧게 휙 쓸어도 넘어간다: 이 거리 이상이고
  const FLICK_PX_PER_MS = 0.16;  // 이 속도 이상일 때
  const RUBBER = 0.3;            // 맨 앞·맨 끝에서 더 밀 때 화면이 따라오는 비율
  const GAP_PX = 16;             // 넘어가는 두 장 사이 틈
  const MAX_TEXT_VW = 0.3;       // 큰 글자 크기: 화면 폭의 30%
  const MAX_TEXT_VH = 0.45;      // 또는 카드 높이의 45% (낮은 폰 화면에서 안 넘치게)
  const MAX_TEXT_PX = 150;
  const MIN_TEXT_PX = 28;
  const TEXT_FIT = 0.97;         // 딱 맞으면 반올림으로 넘칠 수 있어서 3% 여유를 둔다
  const FIT_PAD_PX = 48;         // 카드 안쪽 좌우 여백
  const SLIDE_MS_DEFAULT = 220;
  const MAX_ITEM_PX = 150;       // row 화면: 그림 하나의 가장 큰 크기
  const MIN_ITEM_PX = 24;
  const ROW_GAP_PX = 6;          // 그림 사이 틈
  const SYMBOL_UNITS = 0.8;      // 기호 하나가 차지하는 폭: 그림 크기의 몇 배

  const DEFAULT_LABELS = {
    hint: '👈 손으로 밀어서 넘겨요',
    doneTitle: '다 봤어요!',
    doneSub: '',
    doneSay: null,               // 끝 화면에서 읽을 말 (없으면 읽지 않아요)
    again: '🔁 처음부터',
    exit: '🏠 홈으로',
  };

  /* ---------- 순수 함수 (화면 없이 시험할 수 있어요) ---------- */

  // 섞은 새 목록을 돌려준다 (원본은 그대로)
  function shuffled(list, random = Math.random) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function totalSlides(cards) {
    return cards.reduce((sum, c) => sum + c.steps.length, 0);
  }

  // idx 번째 화면이 어느 카드의 몇 번째 화면인지. 끝을 넘으면 null
  function locate(cards, idx) {
    let rest = idx;
    for (let i = 0; i < cards.length; i++) {
      const n = cards[i].steps.length;
      if (rest < n) return { card: cards[i], cardIndex: i, step: rest, stepCount: n };
      rest -= n;
    }
    return null;
  }

  // row 화면의 parts: 그림 묶음 { src, count } 또는 기호 { text } 가 한 개 이상
  function validRow(parts) {
    return Array.isArray(parts) && parts.length > 0
      && parts.every((p) => p.text || (p.src && Number.isInteger(p.count) && p.count > 0));
  }

  // 카드 목록이 올바른지 본다. 틀리면 어디가 틀렸는지 알려 주며 멈춘다
  function validateCards(cards) {
    if (!Array.isArray(cards) || cards.length === 0) throw new Error('카드가 하나도 없어요.');
    cards.forEach((card, i) => {
      if (!card || !Array.isArray(card.steps) || card.steps.length === 0) {
        throw new Error(`카드 ${i + 1}번에 화면(steps)이 없어요.`);
      }
      card.steps.forEach((s, k) => {
        const ok = (s.type === 'image' && s.src) || (s.type === 'text' && s.text) || (s.type === 'row' && validRow(s.parts));
        if (!ok) throw new Error(`카드 ${i + 1}번의 ${k + 1}번째 화면이 올바르지 않아요.`);
      });
    });
  }

  /* ---------- 화면 ---------- */

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // row 화면: 그림을 개수만큼 늘어놓고 사이에 기호(＋ － ＝)를 넣는다. 크기는 fitRow 가 맞춘다
  function rowEl(parts) {
    const row = el('div', 'cp-row');
    parts.forEach((p) => {
      if (p.text) { row.append(el('span', 'cp-sym', p.text)); return; }
      const group = el('div', 'cp-group');
      for (let i = 0; i < p.count; i++) {
        const img = el('img', 'cp-item');
        img.src = p.src; img.alt = ''; img.draggable = false;
        group.append(img);
      }
      row.append(group);
    });
    return row;
  }

  function start(options) {
    const opts = Object.assign({ shuffle: true, onCardChange: null }, options);
    validateCards(opts.cards);
    const labels = Object.assign({}, DEFAULT_LABELS, opts.labels);
    const cards = opts.shuffle ? shuffled(opts.cards) : opts.cards.slice();
    const total = totalSlides(cards);
    const slideMs = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SLIDE_MS_DEFAULT;
    const state = { pos: 0, busy: false, hintSeen: false, drag: null, cur: null };

    const page = el('div', 'cp-page');
    const bar = el('div', 'cp-progress');
    bar.append(el('i'));
    const stage = el('div', 'cp-stage');
    if (opts.header) page.append(opts.header);
    page.append(bar, stage);
    opts.root.replaceChildren(page);

    const say = (idx) => {
      if (idx >= total) { if (labels.doneSay != null) opts.speak(labels.doneSay); return; }
      const { card, step } = locate(cards, idx);
      const spec = card.steps[step].say;
      if (spec != null) opts.speak(spec);
    };

    const progress = () => {
      bar.firstChild.style.width = `${Math.min(state.pos, total) / total * 100}%`;
      if (opts.onCardChange && state.pos < total) opts.onCardChange(locate(cards, state.pos).card);
    };

    // 큰 글자: 칸을 넘치면 그 글자만 줄인다
    const fit = (slide) => {
      fitRow(slide);
      const text = slide.querySelector('.cp-big');
      if (!text) return;
      const byHeight = stage.clientHeight ? stage.clientHeight * MAX_TEXT_VH : MAX_TEXT_PX;
      let size = Math.max(MIN_TEXT_PX, Math.min(window.innerWidth * MAX_TEXT_VW, MAX_TEXT_PX, byHeight));
      text.style.fontSize = `${size}px`;
      const room = slide.clientWidth - FIT_PAD_PX;
      if (text.offsetWidth > room && room > 0) size = Math.max(MIN_TEXT_PX, size * room / text.offsetWidth * TEXT_FIT);
      text.style.fontSize = `${size}px`;
    };

    // row 화면: 그림 하나의 크기를 칸에 맞춘다. 그림만 있는 화면은 한 줄과 두 줄 중 더 크게 나오는 쪽으로
    const fitRow = (slide) => {
      const row = slide.querySelector('.cp-row');
      if (!row) return;
      const groups = row.querySelectorAll('.cp-group');
      const symbols = row.querySelectorAll('.cp-sym').length;
      const items = [...groups].reduce((sum, g) => sum + g.children.length, 0);
      const single = groups.length === 1 && symbols === 0;
      const style = getComputedStyle(slide);
      const roomW = slide.clientWidth - FIT_PAD_PX;
      const roomH = slide.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      // 줄 수마다 그림 크기를 계산해서 가장 크게 나오는 쪽을 쓴다 (같으면 한 줄)
      const layoutFor = (lines) => {
        const perLine = Math.ceil(items / lines);
        const byWidth = (roomW - (perLine + symbols * 2) * ROW_GAP_PX) / (perLine + symbols * SYMBOL_UNITS);
        const byHeight = (roomH - (lines - 1) * ROW_GAP_PX) / lines;
        return { lines, perLine, size: Math.max(MIN_ITEM_PX, Math.min(MAX_ITEM_PX, byWidth, byHeight)) };
      };
      const choices = single && items > 1 ? [layoutFor(1), layoutFor(2)] : [layoutFor(1)];
      const best = choices.reduce((a, b) => (b.size > a.size ? b : a));
      row.style.setProperty('--cp-item', `${best.size}px`);
      if (best.lines === 2) groups[0].style.width = `${best.perLine * (best.size + ROW_GAP_PX)}px`;
    };

    const finish = (action) => { opts.stopSpeech(); action(); };

    const doneSlide = () => {
      const s = el('div', 'cp-slide cp-done');
      s.append(el('div', 'cp-trophy', '🎉'), el('div', 'cp-title', labels.doneTitle));
      if (labels.doneSub) s.append(el('div', 'cp-sub', labels.doneSub));
      const again = el('button', 'cp-btn cp-btn-primary', labels.again);
      const exit = el('button', 'cp-btn', labels.exit);
      again.onclick = () => finish(() => start(options));
      exit.onclick = () => finish(opts.onExit);
      const row = el('div', 'cp-btns');
      row.append(again, exit);
      s.append(row);
      return s;
    };

    const slideOf = (idx) => {
      if (idx >= total) return doneSlide();
      const { card, cardIndex, step, stepCount } = locate(cards, idx);
      const s = card.steps[step];
      const slide = el('div', `cp-slide cp-s${step}${s.tone ? ` cp-tone-${s.tone}` : ''}`);
      slide.append(el('div', 'cp-meta', `${card.meta ? `${card.meta} · ` : ''}${cardIndex + 1}/${cards.length}`));
      if (s.type === 'image') {
        const img = el('img', 'cp-img');
        img.src = s.src; img.alt = s.alt || ''; img.draggable = false;
        slide.append(img);
      } else if (s.type === 'row') {
        slide.append(rowEl(s.parts));
      } else {
        slide.append(el('div', 'cp-big', s.text));
      }
      if (idx === 0 && !state.hintSeen && labels.hint) slide.append(el('div', 'cp-hint', labels.hint));
      const dots = el('div', 'cp-dots');
      for (let i = 0; i < stepCount; i++) dots.append(el('i', i === step ? 'on' : ''));
      slide.append(dots);
      return slide;
    };

    // idx 번째 화면을 만들어 stage 에 올린다. 가로 위치 offsetX 에서 시작한다
    const mount = (idx, offsetX) => {
      const slide = slideOf(idx);
      slide.style.transition = 'none';
      slide.style.transform = `translateX(${offsetX}px)`;
      stage.append(slide);
      fit(slide);
      return slide;
    };

    const ease = () => `transform ${slideMs}ms ease-out`;
    const finishLater = (fn) => setTimeout(() => { fn(); state.busy = false; }, slideMs + 20);
    const shift = () => stage.clientWidth + GAP_PX;

    // dir: +1 다음 / -1 앞. fresh 는 이미 stage 에 올려 둔 새 화면
    const commit = (dir, fresh) => {
      state.busy = true;
      const old = state.cur;
      void fresh.offsetWidth;   // 시작 위치를 먼저 적용한 뒤 움직인다
      old.style.transition = ease();
      old.style.transform = `translateX(${-dir * shift()}px)`;
      fresh.style.transition = ease();
      fresh.style.transform = 'translateX(0)';
      state.pos += dir; state.cur = fresh; state.hintSeen = true;
      progress(); say(state.pos);
      finishLater(() => old.remove());
    };

    const snapBack = (peek, dir) => {
      state.busy = true;
      state.cur.style.transition = ease();
      state.cur.style.transform = 'translateX(0)';
      if (peek) {
        peek.style.transition = ease();
        peek.style.transform = `translateX(${dir * shift()}px)`;
      }
      finishLater(() => peek && peek.remove());
    };

    const canGo = (dir) => state.pos + dir >= 0 && state.pos + dir <= total;
    const stepBy = (dir) => {   // 키보드(컴퓨터)용
      if (state.busy || state.drag || !canGo(dir)) return;
      commit(dir, mount(state.pos + dir, dir * shift()));
    };

    /* ---------- 손가락으로 밀기: 손가락을 그대로 따라오고, 놓으면 넘어가거나 제자리로 ---------- */
    const clearPeek = () => {
      if (state.drag.peek) state.drag.peek.remove();
      state.drag.peek = null; state.drag.dir = 0;
    };
    const setPeek = (dir) => {
      clearPeek();
      if (!canGo(dir)) return;
      state.drag.dir = dir;
      state.drag.peek = mount(state.pos + dir, dir * shift());
    };
    stage.addEventListener('pointerdown', (e) => {
      if (state.busy || state.drag || e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('button')) return;
      state.drag = { pointerId: e.pointerId, x0: e.clientX, t0: performance.now(), dx: 0, moved: false, peek: null, dir: 0 };
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* 못 잡아도 놀이는 계속 */ }
    });
    stage.addEventListener('pointermove', (e) => {
      const d = state.drag;
      if (!d || d.pointerId !== e.pointerId) return;
      d.dx = e.clientX - d.x0;
      if (!d.moved && Math.abs(d.dx) < TAP_MAX_PX) return;
      d.moved = true;
      const dir = d.dx < 0 ? 1 : -1;
      if (d.dir !== dir) setPeek(dir);
      state.cur.style.transition = 'none';
      state.cur.style.transform = `translateX(${d.peek ? d.dx : d.dx * RUBBER}px)`;
      if (d.peek) d.peek.style.transform = `translateX(${dir * shift() + d.dx}px)`;
    });
    const release = (e, cancelled) => {
      const d = state.drag;
      if (!d || d.pointerId !== e.pointerId) return;
      if (!cancelled) {
        d.dx = e.clientX - d.x0;
        if (Math.abs(d.dx) >= TAP_MAX_PX) {
          d.moved = true;
          const dir = d.dx < 0 ? 1 : -1;
          if (d.dir !== dir) setPeek(dir);
        }
      }
      state.drag = null;
      try { stage.releasePointerCapture(e.pointerId); } catch (err) { /* 이미 풀림 */ }
      if (!d.moved) { if (!cancelled) say(state.pos); return; }   // 살짝 눌렀다 뗐다: 소리 다시
      const dist = Math.abs(d.dx);
      const flick = dist > FLICK_MIN_PX && dist / Math.max(performance.now() - d.t0, 1) > FLICK_PX_PER_MS;
      const far = dist > Math.max(SWIPE_MIN_PX, stage.clientWidth * SWIPE_FRACTION);
      if (!cancelled && d.peek && (flick || far)) commit(d.dir, d.peek);
      else snapBack(d.peek, d.dir);
    };
    stage.addEventListener('pointerup', (e) => release(e, false));
    stage.addEventListener('pointercancel', (e) => release(e, true));

    // 화면이 돌거나 크기가 바뀌면 글자 크기를 다시 맞춘다. 화면을 떠나면 이 듣기 장치들도 걷는다
    const onResize = () => state.cur && fit(state.cur);
    const unlisten = () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
    function onKey(e) {
      if (!page.isConnected) { unlisten(); return; }
      if (e.key === 'ArrowRight') stepBy(1);
      else if (e.key === 'ArrowLeft') stepBy(-1);
    }
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    if (document.fonts) document.fonts.ready.then(onResize);   // 글꼴이 늦게 와도 다시 맞춘다

    state.cur = mount(0, 0);
    progress();
    say(0);   // 첫 화면이 나오면 바로 읽어 준다
    return { destroy: () => { unlisten(); opts.stopSpeech(); page.remove(); } };
  }

  return { start, shuffled, totalSlides, locate, validateCards };
});
