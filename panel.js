// panel.js — makes the controls panel dockable.
//
//   * Drag the panel by its header to move it anywhere (floating).
//   * Drop it within DOCK_ZONE pixels of the left or right edge to dock it there
//     as a full-height sidebar; the 3D view shrinks to make room (see the
//     body.dock-left / body.dock-right rules in index.html).
//   * Header buttons: dock left · float · dock right · collapse.
//   * Where you left it is remembered between visits (localStorage).
//
// This is plain page UI: it doesn't touch WebGL. main.js resizes the canvas to
// its on-screen size every frame, so docking just works.

const DOCK_ZONE = 48;               // px from a window edge that counts as "dock here"
const STORAGE_KEY = 'pole-panel-layout';

const panel = document.getElementById('panel');
const header = panel.querySelector('.panel-header');
const hint = document.getElementById('dock-hint');

// Layout: dock is 'float', 'left' or 'right'; x/y only matter when floating.
const layout = { dock: 'float', x: 14, y: 14, collapsed: false };
try {
  Object.assign(layout, JSON.parse(localStorage.getItem(STORAGE_KEY)) || {});
} catch { /* nothing saved yet, or unreadable: keep the defaults */ }

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch { /* private mode: fine */ }
}

/** Keep a floating panel fully on screen (the window may have been resized). */
function clampToWindow() {
  const rect = panel.getBoundingClientRect();
  layout.x = Math.min(Math.max(0, layout.x), Math.max(0, window.innerWidth - rect.width));
  layout.y = Math.min(Math.max(0, layout.y), Math.max(0, window.innerHeight - rect.height));
}

/** Show the current layout on the page. */
function apply() {
  document.body.classList.toggle('dock-left', layout.dock === 'left');
  document.body.classList.toggle('dock-right', layout.dock === 'right');
  panel.classList.toggle('collapsed', layout.collapsed);

  if (layout.dock === 'float') {
    clampToWindow();
    panel.style.left = `${layout.x}px`;
    panel.style.top = `${layout.y}px`;
  } else {
    panel.style.left = '';
    panel.style.top = '';
  }

  header.querySelectorAll('[data-dock]').forEach((button) => {
    button.classList.toggle('current', button.dataset.dock === layout.dock);
  });
  const collapse = header.querySelector('.collapse');
  collapse.textContent = layout.collapsed ? '+' : '–';
  collapse.title = layout.collapsed ? 'Expand' : 'Collapse';
}

/** Which edge (if any) the pointer is close enough to dock on. */
function dockZoneAt(clientX) {
  if (clientX < DOCK_ZONE) return 'left';
  if (clientX > window.innerWidth - DOCK_ZONE) return 'right';
  return null;
}

// --- Header buttons ---
header.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.dock) {
    // "Float" from a docked side puts the panel back at its home spot, top left.
    if (button.dataset.dock === 'float' && layout.dock !== 'float') {
      layout.x = 14;
      layout.y = 14;
    }
    layout.dock = button.dataset.dock;
  } else if (button.classList.contains('collapse')) {
    layout.collapsed = !layout.collapsed;
  }
  apply();
  save();
  button.blur(); // give the arrow keys back to the camera
});

// --- Dragging by the header ---
let drag = null; // { offsetX, offsetY } while dragging

header.addEventListener('pointerdown', (event) => {
  if (event.target.closest('button') || event.button !== 0) return;

  // Pulling a docked panel off its edge turns it back into a floating one,
  // centered under the pointer horizontally so it doesn't jump away.
  if (layout.dock !== 'float') {
    layout.dock = 'float';
    layout.x = event.clientX - 125;
    layout.y = event.clientY - 16;
    apply();
  }
  const floating = panel.getBoundingClientRect();
  drag = { offsetX: event.clientX - floating.left, offsetY: event.clientY - floating.top };
  header.setPointerCapture(event.pointerId);
  event.preventDefault(); // don't select text while dragging
});

header.addEventListener('pointermove', (event) => {
  if (!drag) return;
  layout.x = event.clientX - drag.offsetX;
  layout.y = event.clientY - drag.offsetY;
  apply();
  const zone = dockZoneAt(event.clientX);
  hint.className = zone ?? '';
});

function endDrag(event) {
  if (!drag) return;
  drag = null;
  const zone = dockZoneAt(event.clientX);
  if (zone) layout.dock = zone;
  hint.className = '';
  apply();
  save();
}
header.addEventListener('pointerup', endDrag);
header.addEventListener('pointercancel', endDrag);

window.addEventListener('resize', () => { if (layout.dock === 'float') apply(); });

apply();
