/* Deterministic promo timeline.
 * __renderAt(seconds) is the single source of truth used by the frame capture.
 * No CSS transitions, timers or random values are allowed inside the scenes. */

(() => {
  const TOTAL = 44;
  const FADE_IN = 0.42;
  const FADE_OUT = 0.3;
  const COURIER_PATH = document.querySelector('[data-courier-progress]');
  const COURIER_PARCEL = document.getElementById('courier-parcel');
  const COURIER_LENGTH = COURIER_PATH ? COURIER_PATH.getTotalLength() : 0;
  const SCENES = [...document.querySelectorAll('.scene')];
  const TIMELINE = document.getElementById('timeline');
  const STEPS = [...document.querySelectorAll('.tstep')];

  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const easeOutQuint = (p) => 1 - Math.pow(1 - p, 5);
  const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);
  const easeInOutCubic = (p) =>
    p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;

  function reveal(el, u) {
    const delay = Number(el.dataset.in || 0);
    const duration = Number(el.dataset.dur || 0.74);
    const p = clamp((u - delay) / duration);
    const e = easeOutQuint(p);
    const x = Number(el.dataset.x || 0);
    const y = Number(el.dataset.y ?? 32);
    const hasRot = el.dataset.rot !== undefined;
    const initialScale = el.dataset.scale !== undefined ? Number(el.dataset.scale) : hasRot ? 0.94 : 1;
    const scale = initialScale + (1 - initialScale) * e;
    let transform = `translate3d(${((1 - e) * x).toFixed(3)}px, ${((1 - e) * y).toFixed(3)}px, 0)`;
    if (hasRot) transform += ` rotate(${Number(el.dataset.rot)}deg)`;
    if (initialScale !== 1) transform += ` scale(${scale.toFixed(5)})`;
    el.style.opacity = e.toFixed(4);
    el.style.transform = transform;
  }

  function animateScene(scene, u, duration) {
    for (const el of scene.querySelectorAll('[data-in]')) reveal(el, u);

    for (const heading of scene.querySelectorAll('[data-lines]')) {
      const base = Number(heading.dataset.lines || 0);
      [...heading.querySelectorAll('.line > span')].forEach((line, index) => {
        const p = clamp((u - base - index * 0.095) / 0.82);
        const e = easeOutQuint(p);
        line.style.transform = `translate3d(0, ${((1 - e) * 112).toFixed(3)}%, 0)`;
      });
    }

    for (const rule of scene.querySelectorAll('[data-rule]')) {
      const p = clamp((u - Number(rule.dataset.rule || 0)) / 0.62);
      rule.style.transform = `scaleX(${easeOutQuint(p).toFixed(5)})`;
    }

    for (const img of scene.querySelectorAll('[data-ken]')) {
      const progress = clamp(u / duration);
      const scale = 1.035 + progress * 0.052;
      img.style.transform = `translate3d(${(0.5 - progress) * 8}px, 0, 0) scale(${scale.toFixed(4)})`;
    }

    if (scene.id === 'scene-courier') {
      const progress = easeInOutCubic(clamp((u - 1.04) / 1.76));
      if (COURIER_PATH) COURIER_PATH.style.strokeDashoffset = String(1 - progress);
      if (COURIER_PARCEL && COURIER_LENGTH) {
        const point = COURIER_PATH.getPointAtLength(progress * COURIER_LENGTH);
        COURIER_PARCEL.setAttribute('transform', `translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})`);
      }
      const toast = scene.querySelector('[data-courier-toast]');
      if (toast) {
        const e = easeOutQuint(clamp((u - 2.76) / 0.38));
        toast.style.opacity = e.toFixed(4);
        toast.style.transform = `translate3d(0, ${((1 - e) * 17).toFixed(3)}px, 0)`;
      }
    }

    if (scene.id === 'scene-protection') {
      const check = scene.querySelector('[data-shield-check]');
      if (check) {
        const p = clamp((u - 0.94) / 0.88);
        check.style.strokeDashoffset = String(1 - easeOutCubic(p));
      }
      [...scene.querySelectorAll('.pstep')].forEach((step, index) => {
        step.classList.toggle('is-on', u >= 1.03 + index * 0.58);
      });
    }
  }

  function sceneOpacity(scene, t) {
    const start = Number(scene.dataset.start);
    const end = Number(scene.dataset.end);
    if (t < start || t > end + FADE_OUT) return 0;
    const entering = easeOutCubic(clamp((t - start) / FADE_IN));
    const leaving = 1 - easeOutCubic(clamp((t - end) / FADE_OUT));
    return Math.min(entering, leaving);
  }

  function renderAt(seconds) {
    const t = clamp(seconds, 0, TOTAL);
    let activeIndex = SCENES.findIndex(
      (scene) => t >= Number(scene.dataset.start) && t < Number(scene.dataset.end),
    );
    if (activeIndex === -1) activeIndex = SCENES.length - 1;

    SCENES.forEach((scene) => {
      const opacity = sceneOpacity(scene, t);
      scene.style.opacity = opacity.toFixed(4);
      scene.style.visibility = opacity > 0.0001 ? 'visible' : 'hidden';
      if (opacity > 0.0001) {
        animateScene(scene, t - Number(scene.dataset.start), Number(scene.dataset.end) - Number(scene.dataset.start));
      }
    });

    // During a crossfade keep the chrome tied to whichever frame still owns the
    // screen. Otherwise a black logo would switch on while a dark scene is
    // still fully visible at the boundary.
    let chromeScene = SCENES[activeIndex];
    let strongest = 0;
    for (const scene of SCENES) {
      const opacity = Number(scene.style.opacity);
      if (opacity > strongest) {
        strongest = opacity;
        chromeScene = scene;
      }
    }
    document.body.dataset.tone = chromeScene.dataset.tone;

    const featureIndex = activeIndex - 1;
    const featureActive = featureIndex >= 0 && featureIndex < STEPS.length;
    if (featureActive) {
      const scene = SCENES[activeIndex];
      const p = clamp(
        (t - Number(scene.dataset.start)) / (Number(scene.dataset.end) - Number(scene.dataset.start)),
      );
      STEPS.forEach((step, index) => {
        const fill = step.querySelector('.tstep-fill');
        step.classList.toggle('is-active', index === featureIndex);
        step.classList.toggle('is-done', index < featureIndex);
        if (fill) {
          fill.style.transform = `scaleX(${index < featureIndex ? 1 : index === featureIndex ? p : 0})`;
        }
      });
      TIMELINE.style.opacity = sceneOpacity(scene, t).toFixed(4);
      TIMELINE.style.visibility = 'visible';
    } else {
      TIMELINE.style.opacity = '0';
      TIMELINE.style.visibility = 'hidden';
    }
  }

  window.__renderAt = renderAt;
  window.__PROMO_TOTAL__ = TOTAL;

  const params = new URLSearchParams(location.search);
  const capture = params.has('capture');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (params.has('t')) {
    renderAt(Number(params.get('t')));
  } else if (!capture && !reduced) {
    const started = performance.now();
    const tick = (now) => {
      renderAt(((now - started) / 1000) % TOTAL);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } else {
    // The static fallback is the finished offer, not the blank first frame.
    renderAt(43.15);
  }
})();
