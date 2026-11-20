const STORAGE_PREFIX = 'urlnote:';
const DEFAULT_COLOR = 'yellow';
const VALID_COLORS = ['yellow', 'orange', 'blue', 'white', 'red', 'gray'];

const noteInput = document.getElementById('note');
const saveBtn = document.getElementById('saveBtn');
const deleteBtn = document.getElementById('deleteBtn');
const statusEl = document.getElementById('status');
const urlText = document.getElementById('urlText');
const swatchesEl = document.getElementById('swatches');

let currentTab = null;
let currentUrl = null;
let selectedColor = DEFAULT_COLOR;

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? '#fca5a5' : '#93c5fd';
}

function getStorageKey(url) {
  return `${STORAGE_PREFIX}${url}`;
}

function isHttpUrl(url) {
  return typeof url === 'string' && (
    url.startsWith('http://') || url.startsWith('https://')
  );
}

function normalizeUrl(rawUrl) {
  const u = new URL(rawUrl);
  u.hash = '';
  return u.toString();
}

function selectColor(color) {
  selectedColor = VALID_COLORS.includes(color) ? color : DEFAULT_COLOR;
  swatchesEl.querySelectorAll('.swatch').forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.color === selectedColor);
  });
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function loadExistingNote(url) {
  const key = getStorageKey(url);
  const result = await chrome.storage.local.get(key);
  const note = result[key];

  if (!note) {
    noteInput.value = '';
    selectColor(DEFAULT_COLOR);
    return;
  }

  noteInput.value = note.text || '';
  selectColor(note.color || DEFAULT_COLOR);
}

async function notifyContentScript(note) {
  try {
    await chrome.tabs.sendMessage(currentTab.id, {
      type: 'NOTE_UPDATED',
      url: currentUrl,
      note
    });
  } catch (messageError) {
    // Content script may be unreachable on certain special pages.
  }
}

async function init() {
  currentTab = await getActiveTab();

  if (!currentTab || !currentTab.url || !isHttpUrl(currentTab.url)) {
    urlText.textContent = 'URL: unsupported page';
    noteInput.disabled = true;
    saveBtn.disabled = true;
    deleteBtn.disabled = true;
    swatchesEl.querySelectorAll('.swatch').forEach((b) => (b.disabled = true));
    setStatus('Does not work on this page. Open an http/https page.', true);
    return;
  }

  currentUrl = normalizeUrl(currentTab.url);
  urlText.textContent = `URL: ${currentUrl}`;

  await loadExistingNote(currentUrl);
  noteInput.focus();
}

swatchesEl.addEventListener('click', (event) => {
  const btn = event.target.closest('.swatch');
  if (btn) {
    selectColor(btn.dataset.color);
  }
});

saveBtn.addEventListener('click', async () => {
  try {
    if (!currentUrl || !currentTab?.id) {
      setStatus('No valid tab found.', true);
      return;
    }

    const text = noteInput.value.trim();

    if (!text) {
      setStatus('Note is empty. Write something or use Delete.', true);
      return;
    }

    saveBtn.disabled = true;

    const note = {
      url: currentUrl,
      text,
      color: selectedColor,
      updatedAt: Date.now()
    };

    await chrome.storage.local.set({ [getStorageKey(currentUrl)]: note });
    await notifyContentScript(note);

    setStatus('Saved. Your note is active for this URL.');
  } catch (error) {
    console.error(error);
    setStatus('An error occurred while saving.', true);
  } finally {
    saveBtn.disabled = false;
  }
});

deleteBtn.addEventListener('click', async () => {
  try {
    if (!currentUrl) {
      setStatus('No valid tab found.', true);
      return;
    }

    deleteBtn.disabled = true;

    await chrome.storage.local.remove(getStorageKey(currentUrl));
    await notifyContentScript(null);

    noteInput.value = '';
    selectColor(DEFAULT_COLOR);
    setStatus('Note deleted for this URL.');
  } catch (error) {
    console.error(error);
    setStatus('An error occurred while deleting.', true);
  } finally {
    deleteBtn.disabled = false;
  }
});

noteInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    saveBtn.click();
  }
});

init().catch((error) => {
  console.error(error);
  setStatus('Failed to initialize.', true);
});
