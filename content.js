const STORAGE_PREFIX = 'urlnote:';
const PANEL_ID = 'url-notes-panel';
// Interactions with the panel must not reach host-page handlers (e.g. "click outside modal" closers).
// Guarded by window capture listeners registered at document_start, ahead of any page listener.
const PANEL_GUARDED_EVENTS = [
  'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick',
  'auxclick', 'contextmenu', 'touchstart', 'touchend'
];
let navigationRevision = 0;

const COLORS = {
  yellow: { bg: '#fef9c3', border: '#eab308', text: '#3f2d00' },
  orange: { bg: '#ffedd5', border: '#f97316', text: '#431407' },
  blue:   { bg: '#dbeafe', border: '#3b82f6', text: '#0b2447' },
  white:  { bg: '#ffffff', border: '#cbd5e1', text: '#111827' },
  red:    { bg: '#fee2e2', border: '#ef4444', text: '#450a0a' },
  gray:   { bg: '#e5e7eb', border: '#9ca3af', text: '#111827' }
};

function getStorageKey(url) {
  return `${STORAGE_PREFIX}${url}`;
}

// Normalize URL: drop hash so #section anchors share one note per page.
function currentUrlKey() {
  const u = new URL(location.href);
  u.hash = '';
  return u.toString();
}

function removePanel() {
  const existing = document.getElementById(PANEL_ID);
  if (existing) {
    existing.remove();
  }
}

function renderPanel(note) {
  removePanel();

  const revision = navigationRevision;
  if (!note || !note.text) {
    return;
  }

  const color = COLORS[note.color] || COLORS.yellow;

  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.setAttribute('data-url-notes', '1');

  Object.assign(panel.style, {
    position: 'fixed',
    top: '16px',
    right: '16px',
    zIndex: '2147483647',
    maxWidth: '320px',
    minWidth: '200px',
    padding: '12px 14px',
    borderRadius: '10px',
    background: color.bg,
    border: `1px solid ${color.border}`,
    borderLeft: `5px solid ${color.border}`,
    color: color.text,
    font: '13px/1.5 Arial, Helvetica, sans-serif',
    boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word'
  });

  const closeBtn = document.createElement('span');
  closeBtn.textContent = '\u00d7';
  Object.assign(closeBtn.style, {
    position: 'absolute',
    top: '4px',
    right: '8px',
    cursor: 'pointer',
    fontSize: '18px',
    lineHeight: '1',
    opacity: '0.55',
    userSelect: 'none'
  });
  closeBtn.title = 'Close (hides until next visit)';
  closeBtn.setAttribute('data-url-notes-close', '1');

  const body = document.createElement('div');
  body.style.paddingRight = '14px';
  body.textContent = note.text;

  panel.appendChild(closeBtn);
  panel.appendChild(body);

  const attach = () => {
    if (document.body && revision === navigationRevision) {
      document.body.appendChild(panel);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach, { once: true });
  } else {
    attach();
  }
}

// Stops panel events before page listeners see them, so the panel's own actions run here.
function guardPanelEvent(event) {
  const panel = document.getElementById(PANEL_ID);
  if (!panel || !(event.target instanceof Node) || !panel.contains(event.target)) {
    return;
  }

  event.stopImmediatePropagation();

  const closeBtn = panel.querySelector('[data-url-notes-close]');
  if (!closeBtn || !closeBtn.contains(event.target)) {
    return;
  }

  if (event.type === 'mousedown') {
    // Keep focus where it is (e.g. inside a page modal that closes on focus loss).
    event.preventDefault();
  } else if (event.type === 'click') {
    panel.remove();
  }
}

for (const type of PANEL_GUARDED_EVENTS) {
  window.addEventListener(type, guardPanelEvent, true);
}

async function loadNote() {
  const revision = ++navigationRevision;
  const key = getStorageKey(currentUrlKey());
  try {
    const result = await chrome.storage.local.get(key);
    if (revision === navigationRevision) {
      renderPanel(result[key] || null);
    }
  } catch (error) {
    console.error('URL Notes error:', error);
  }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== 'NOTE_UPDATED') {
    return;
  }
  if (message.url !== currentUrlKey()) {
    return;
  }
  navigationRevision++;
  renderPanel(message.note);
});

navigation.addEventListener('currententrychange', (event) => {
  if (event.from.url !== location.href) {
    removePanel();
    loadNote();
  }
});

loadNote();
