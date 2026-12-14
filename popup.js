const STORAGE_PREFIX = 'urlnote:';
const DEFAULT_COLOR = 'yellow';
const VALID_COLORS = ['yellow', 'orange', 'blue', 'white', 'red', 'gray'];

const noteInput = document.getElementById('note');
const saveBtn = document.getElementById('saveBtn');
const deleteBtn = document.getElementById('deleteBtn');
const statusEl = document.getElementById('status');
const urlText = document.getElementById('urlText');
const swatchesEl = document.getElementById('swatches');
const dataSelect = document.getElementById('dataSelect');
const importInput = document.getElementById('importInput');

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

function formatLocalDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
}

async function exportNotes() {
  try {
    const all = await chrome.storage.local.get(null);
    const notes = Object.entries(all)
      .filter(([key]) => key.startsWith(STORAGE_PREFIX))
      .map(([, note]) => note);

    if (notes.length === 0) {
      setStatus('No notes to export.', true);
      return;
    }

    downloadJson(`url-notes-${formatLocalDate(new Date())}.json`, notes);
    setStatus(`Exported ${notes.length} notes.`);
  } catch (error) {
    console.error(error);
    setStatus('An error occurred while exporting.', true);
  }
}

function sanitizeImportedNote(entry) {
  if (typeof entry !== 'object' || entry === null || !isHttpUrl(entry.url)) {
    return null;
  }

  let url;
  try {
    url = normalizeUrl(entry.url);
  } catch (error) {
    return null;
  }

  const text = typeof entry.text === 'string' ? entry.text.trim() : '';
  if (!text) {
    return null;
  }

  return {
    url,
    text,
    color: VALID_COLORS.includes(entry.color) ? entry.color : DEFAULT_COLOR,
    updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : Date.now()
  };
}

async function importNotes(file) {
  try {
    let entries;
    try {
      entries = JSON.parse(await file.text());
    } catch (parseError) {
      entries = null;
    }

    if (!Array.isArray(entries)) {
      setStatus('Invalid file: expected a URL Notes export.', true);
      return;
    }

    let skipped = 0;
    const candidates = new Map();

    for (const entry of entries) {
      const note = sanitizeImportedNote(entry);
      if (!note) {
        skipped++;
        continue;
      }

      const key = getStorageKey(note.url);
      const previous = candidates.get(key);
      if (previous) {
        skipped++;
        if (note.updatedAt <= previous.updatedAt) {
          continue;
        }
      }
      candidates.set(key, note);
    }

    const toWrite = {};
    let imported = 0;

    if (candidates.size > 0) {
      const existing = await chrome.storage.local.get([...candidates.keys()]);
      for (const [key, note] of candidates) {
        if (existing[key] && !(note.updatedAt > existing[key].updatedAt)) {
          skipped++;
          continue;
        }
        toWrite[key] = note;
        imported++;
      }
    }

    if (imported > 0) {
      await chrome.storage.local.set(toWrite);

      const currentNote = currentUrl ? toWrite[getStorageKey(currentUrl)] : null;
      if (currentNote) {
        await loadExistingNote(currentUrl);
        await notifyContentScript(currentNote);
      }
    }

    setStatus(`Imported ${imported}, skipped ${skipped} (older or invalid).`);
  } catch (error) {
    console.error(error);
    setStatus('An error occurred while importing.', true);
  }
}

dataSelect.addEventListener('change', async () => {
  const action = dataSelect.value;
  dataSelect.value = '';

  if (action === 'export') {
    await exportNotes();
  } else if (action === 'import') {
    importInput.click();
  }
});

importInput.addEventListener('change', async () => {
  const file = importInput.files[0];
  importInput.value = '';

  if (file) {
    await importNotes(file);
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
