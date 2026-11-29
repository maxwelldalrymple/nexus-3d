// One shared tooltip for every element with a data-tip attribute. It only appears when the mouse is held
// still over the element (moving restarts the wait; clicking or leaving hides it), sits above the element
// and stays inside the window.

const tip = document.getElementById("tooltip");
const HOLD_MS = 900; // how long the mouse must rest before a tip appears
const STILL_PX = 4; // moving less than this still counts as holding still
let timer = null;
let current = null;
let restX = 0;
let restY = 0;

function show(target) {
  tip.textContent = target.dataset.tip;
  tip.classList.add("visible");
  const r = target.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  const margin = 8;
  let left = r.left + r.width / 2 - t.width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - t.width - margin));
  // above the element if there's room (bottom bar), otherwise below (top bar)
  let top = r.top - t.height - margin;
  if (top < margin) top = r.bottom + margin;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hide() {
  clearTimeout(timer);
  tip.classList.remove("visible");
  current = null;
}

// start (or restart) the wait whenever the mouse moves onto or over an element with a tip
function move(ev) {
  const target = ev.target.closest?.("[data-tip]");
  if (!target) {
    if (current) hide();
    return;
  }
  const moved = Math.hypot(ev.clientX - restX, ev.clientY - restY) >= STILL_PX;
  if (target === current && !moved) return;
  if (target !== current || tip.classList.contains("visible")) tip.classList.remove("visible");
  current = target;
  restX = ev.clientX;
  restY = ev.clientY;
  clearTimeout(timer);
  timer = setTimeout(() => show(target), HOLD_MS);
}

function leave(ev) {
  const target = ev.target.closest?.("[data-tip]");
  if (target && !target.contains(ev.relatedTarget)) hide();
}

document.addEventListener("mousemove", move);
document.addEventListener("mouseout", leave);
document.addEventListener("pointerdown", hide); // don't cover a control while it's being used
document.addEventListener("wheel", hide, { passive: true });
