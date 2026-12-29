/**
 * Delete effect: a sheet is crumpled into a ball and thrown in an arc into a bin that pops up in the corner.
 * Resolves when the ball has landed. With reduced motion it resolves at once and shows nothing.
 */
import "./crumple.css";

let uid = 0;

function makeTrash(): HTMLElement {
  const bin = document.createElement("div");
  bin.className = "trash-fx";
  bin.setAttribute("aria-hidden", "true");
  bin.innerHTML = `<div class="trash-lid"><i></i></div><div class="trash-body"><span></span><span></span><span></span></div>`;
  document.body.appendChild(bin);
  return bin;
}

/** `sheet` gives position, size and paper colour. `picture` is what is printed on it. */
export async function crumpleToTrash(sheet: HTMLElement, picture: HTMLElement): Promise<void> {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const full = sheet.getBoundingClientRect();
  // If it is taller than the screen, crumple only the part that is visible.
  const top = Math.max(full.top, 0);
  const bottom = Math.min(full.bottom, window.innerHeight);
  const rect = { left: full.left, top, width: full.width, height: bottom - top };
  if (rect.width < 4 || rect.height < 4) return;

  // Creases: Perlin noise displaces the pixels, a little more every frame.
  const id = `crumple-${++uid}`;
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "fixed";
  svg.innerHTML = `<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="${uid}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter>`;
  document.body.appendChild(svg);
  const disp = svg.querySelector("feDisplacementMap")!;

  const color = getComputedStyle(sheet).backgroundColor;
  const stage = document.createElement("div");
  stage.className = "crumple-fx";
  Object.assign(stage.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const paper = document.createElement("div");
  paper.className = "crumple-paper";
  paper.style.background = color;
  paper.style.filter = `url(#${id})`;
  picture.style.transform = `translateY(${full.top - top}px)`;
  paper.appendChild(picture);
  const shade = document.createElement("div");
  shade.className = "crumple-shade";
  paper.appendChild(shade);
  stage.appendChild(paper);

  // The ball: an uneven polygon with creases made by lighting a noise texture.
  const ball = Math.round(Math.min(76, Math.max(56, Math.min(rect.width, rect.height) * 0.45)));
  const ballEl = document.createElement("div");
  ballEl.className = "crumple-ball";
  Object.assign(ballEl.style, { width: `${ball}px`, height: `${ball}px`, left: `${rect.width / 2 - ball / 2}px`, top: `${rect.height / 2 - ball / 2}px` });
  ballEl.innerHTML = ballSvg(`${id}-b`, color);
  stage.appendChild(ballEl);
  document.body.appendChild(stage);
  sheet.style.visibility = "hidden";

  const bin = makeTrash();
  const binRect = bin.getBoundingClientRect();

  // 1. Tilt and curl the edges. 2. Shrink into a ball.
  const sx = ball / rect.width;
  const sy = ball / rect.height;
  const t0 = performance.now();
  const CRUMPLE = 760;
  let raf = 0;
  const tick = (now: number) => {
    const k = Math.min(1, (now - t0) / CRUMPLE);
    disp.setAttribute("scale", String(Math.round(34 * Math.min(1, k * 1.6))));
    if (k < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  bin.classList.add("is-in");
  const crumple = paper.animate(
    [
      { transform: "perspective(700px) rotateX(0) rotateY(0) rotate(0) scale(1, 1)", borderRadius: "6px", opacity: 1, offset: 0 },
      { transform: "perspective(700px) rotateX(10deg) rotateY(-12deg) rotate(-3deg) scale(0.96, 0.98)", borderRadius: "8px", opacity: 1, offset: 0.22 },
      { transform: `perspective(700px) rotateX(24deg) rotateY(18deg) rotate(5deg) scale(${Math.max(sx * 2.2, 0.35)}, ${Math.min(1.15, Math.max(sy * 1.6, 0.55))})`, borderRadius: "34%", opacity: 1, offset: 0.55 },
      { transform: `perspective(700px) rotate(-14deg) scale(${sx * 1.25}, ${sy * 1.25})`, borderRadius: "50%", opacity: 0, offset: 0.85 },
      { transform: `perspective(700px) rotate(-14deg) scale(${sx}, ${sy})`, borderRadius: "50%", opacity: 0, offset: 1 },
    ],
    { duration: CRUMPLE, easing: "cubic-bezier(0.55, 0, 0.35, 1)", fill: "forwards" },
  );
  shade.animate([{ opacity: 0 }, { opacity: 0.4, offset: 0.3 }, { opacity: 1 }], { duration: CRUMPLE * 0.8, easing: "ease-in", fill: "forwards" });
  ballEl.animate(
    [
      { transform: "scale(1.9) rotate(-40deg)", opacity: 0, offset: 0 },
      { transform: "scale(1.9) rotate(-40deg)", opacity: 0, offset: 0.48 },
      { transform: "scale(1.25) rotate(-10deg)", opacity: 1, offset: 0.75 },
      { transform: "scale(0.92) rotate(8deg)", opacity: 1, offset: 0.9 },
      { transform: "scale(1) rotate(0deg)", opacity: 1, offset: 1 },
    ],
    { duration: CRUMPLE, easing: "ease-out", fill: "forwards" },
  );
  await crumple.finished;
  cancelAnimationFrame(raf);
  paper.remove();
  await new Promise((r) => setTimeout(r, 120));

  // 3. Fly in a parabola into the bin.
  bin.classList.add("is-open");
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const tx = binRect.left + binRect.width / 2 - cx;
  const ty = binRect.top + 10 - cy;
  const peak = Math.min(ty, 0) - 160;
  const frames: Keyframe[] = [];
  const N = 20;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = 2 * (1 - t) * t * peak + t * t * ty;
    const s = t > 0.9 ? 1 - (t - 0.9) * 5 : 1;
    frames.push({ transform: `translate(${tx * t}px, ${y}px) rotate(${t * 420}deg) scale(${s})` });
  }
  await ballEl.animate(frames, { duration: 820, easing: "linear", fill: "forwards" }).finished;

  // 4. Close the lid, gulp, leave.
  bin.classList.remove("is-open");
  bin.classList.add("is-gulp");
  stage.remove();
  svg.remove();
  window.setTimeout(() => {
    bin.classList.add("is-out");
    window.setTimeout(() => bin.remove(), 320);
  }, 420);
}

function ballSvg(id: string, color: string): string {
  // 16 points at uneven distances from the centre
  const pts: string[] = [];
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 40 + Math.random() * 8;
    pts.push(`${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`);
  }
  const seed = Math.floor(Math.random() * 100);
  return `<svg viewBox="0 0 100 100" width="100%" height="100%">
<defs>
<filter id="${id}" x="0" y="0" width="100%" height="100%">
<feTurbulence type="turbulence" baseFrequency="0.07" numOctaves="3" seed="${seed}" result="t"/>
<feDiffuseLighting in="t" lighting-color="#ffffff" surfaceScale="2.4" result="l"><feDistantLight azimuth="235" elevation="48"/></feDiffuseLighting>
<feComposite in="l" in2="SourceGraphic" operator="in" result="lit"/>
<feBlend in="lit" in2="SourceGraphic" mode="multiply"/>
</filter>
<radialGradient id="${id}-s" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></radialGradient>
</defs>
<polygon points="${pts.join(" ")}" fill="${color}" filter="url(#${id})"/>
<polygon points="${pts.join(" ")}" fill="url(#${id}-s)"/>
</svg>`;
}
