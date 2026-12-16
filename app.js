const statusEl = document.getElementById('status');
const chooseBtn = document.getElementById('choose');
const openBtn = document.getElementById('open');
const status = (msg) => { statusEl.textContent = msg; };

// --- IndexedDB handle storage (same as the test page) ---
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('calibre-reader', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function saveHandle(handle) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'library');
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
}
async function loadHandle() {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction('handles').objectStore('handles').get('library');
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

// --- library entry point (Step 2 fills this in) ---
async function enterLibrary(dirHandle) {
  status('Library open: "' + dirHandle.name + '". Step 2 will list books here.');
  chooseBtn.classList.add('hidden');
  openBtn.classList.add('hidden');
  // Prove metadata.db is reachable without scanning the tree:
  try {
    const dbHandle = await dirHandle.getFileHandle('metadata.db');
    const dbFile = await dbHandle.getFile();
    status('Library open. metadata.db found, ' +
      (dbFile.size / 1024 / 1024).toFixed(1) + ' MB. Ready for Step 2.');
  } catch (e) {
    status('Folder opened, but no metadata.db at the top level. ' +
      'Did you pick the Calibre library root?');
  }
}

chooseBtn.addEventListener('click', async () => {
  try {
    const handle = await window.showDirectoryPicker();
    await saveHandle(handle);
    enterLibrary(handle);
  } catch (e) {
    if (e.name !== 'AbortError') status('Could not open folder: ' + e.message);
  }
});

openBtn.addEventListener('click', async () => {
  try {
    const handle = await loadHandle();
    let perm = await handle.queryPermission({ mode: 'read' });
    if (perm !== 'granted') perm = await handle.requestPermission({ mode: 'read' });
    if (perm === 'granted') enterLibrary(handle);
    else status('Permission denied. Tap "Open my library" to try again.');
  } catch (e) { status('Could not reopen folder: ' + e.message); }
});

// --- startup: which button state? ---
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  if (!window.showDirectoryPicker) {
    status('This browser does not support folder access. Use Chrome 132+.');
    return;
  }
  const saved = await loadHandle();
  if (saved) {
    openBtn.classList.remove('hidden');
    status('Welcome back. One tap to open your library.');
  } else {
    chooseBtn.classList.remove('hidden');
    status('First run: choose your Calibre folder.');
  }
})();
