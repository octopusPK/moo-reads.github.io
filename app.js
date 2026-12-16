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

let libraryDir = null;
let allBooks = [];

async function enterLibrary(dirHandle) {
  libraryDir = dirHandle;
  chooseBtn.classList.add('hidden');
  openBtn.classList.add('hidden');
  status('Reading library database…');

  const dbHandle = await dirHandle.getFileHandle('metadata.db');
  const dbFile = await dbHandle.getFile();
  const buf = new Uint8Array(await dbFile.arrayBuffer());

  const SQL = await initSqlJs({
    locateFile: (f) =>
      'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/' + f,
  });
  const db = new SQL.Database(buf);

  // One row per book, formats gathered with GROUP_CONCAT.
  const res = db.exec(`
    SELECT b.id, b.title, b.author_sort, b.path, b.has_cover,
           GROUP_CONCAT(d.format) AS formats
    FROM books b
    LEFT JOIN data d ON d.book = b.id
    GROUP BY b.id
    ORDER BY b.author_sort, b.title
  `);

  const cols = res[0].columns;
  allBooks = res[0].values.map((row) =>
    Object.fromEntries(row.map((v, i) => [cols[i], v])));

  status(allBooks.length + ' books. Tap one to open (reader comes in Step 3).');
  document.getElementById('search').classList.remove('hidden');
  renderBooks(allBooks);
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
