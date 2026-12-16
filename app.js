window.addEventListener('error', (e) => {
  document.getElementById('status').textContent =
    'Error: ' + e.message + ' (line ' + e.lineno + ')';
});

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
  try {
    const dbHandle = await dirHandle.getFileHandle('metadata.db');
    const dbFile = await dbHandle.getFile();
    const buf = new Uint8Array(await dbFile.arrayBuffer());
    status('Database file read (' + (buf.length/1024/1024).toFixed(1) + ' MB). Loading sql.js…');

    const SQL = await initSqlJs({
      locateFile: (f) =>
        'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/' + f,
    });
    status('sql.js loaded. Querying…');
    const db = new SQL.Database(buf);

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
  } catch (e) {
    status('Database step failed: ' + e.name + ' — ' + e.message);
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

const libraryEl = document.getElementById('library');
const searchEl = document.getElementById('search');

function renderBooks(books) {
  libraryEl.innerHTML = '';
  // Cap the first render; search narrows it down.
  for (const book of books.slice(0, 200)) {
    const row = document.createElement('div');
    row.className = 'book';
    const badges = (book.formats || '')
      .split(',').filter(Boolean)
      .map((f) => `<span class="badge">${f}</span>`).join('');
    row.innerHTML = `
      <img alt="" data-path="${book.path}" data-cover="${book.has_cover}">
      <div>
        <div class="title"></div>
        <div class="author"></div>
        <div>${badges}</div>
      </div>`;
    row.querySelector('.title').textContent = book.title;
    row.querySelector('.author').textContent = book.author_sort;
    row.addEventListener('click', () =>
      status('"' + book.title + '" — reader arrives in Step 3.'));
    libraryEl.appendChild(row);
  }
  observeCovers();
}

// Covers load only when their row scrolls into view.
const coverObserver = new IntersectionObserver(async (entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const img = entry.target;
    coverObserver.unobserve(img);
    if (img.dataset.cover !== '1') continue;
    try {
      const url = await fileUrlFromPath(img.dataset.path + '/cover.jpg');
      if (url) img.src = url;
    } catch (e) { /* missing cover: leave the grey box */ }
  }
}, { rootMargin: '200px' });

function observeCovers() {
  libraryEl.querySelectorAll('img[data-path]')
    .forEach((img) => coverObserver.observe(img));
}

// Walk the directory handle by path segments: "Author/Title (123)/cover.jpg"
async function fileUrlFromPath(path) {
  let dir = libraryDir;
  const parts = path.split('/');
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  const fh = await dir.getFileHandle(parts[parts.length - 1]);
  const file = await fh.getFile();
  return URL.createObjectURL(file);
}

searchEl.addEventListener('input', () => {
  const q = searchEl.value.trim().toLowerCase();
  if (!q) { renderBooks(allBooks); return; }
  renderBooks(allBooks.filter((b) =>
    b.title.toLowerCase().includes(q) ||
    (b.author_sort || '').toLowerCase().includes(q)));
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
