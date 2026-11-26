import { archiveItem } from './requests.js';

const title = document.getElementById('title');
const archive = document.getElementById('archive');
const compact = document.getElementById('compact');
const status = document.getElementById('status');
let current;

async function loadItems() {
  const response = await fetch('/api/items');
  if (!response.ok) throw new Error('Reading list unavailable');
  const items = await response.json();
  current = items.find((entry) => !entry.archived);
  title.textContent = current?.title ?? 'All caught up';
  archive.disabled = !current;
}

async function onArchive() {
  if (!current) return;
  archive.disabled = true;
  try {
    await archiveItem(current.id);
    status.textContent = 'Archived';
    await loadItems();
  } catch {
    status.textContent = 'Archive failed. Please try again.';
    archive.disabled = false;
  }
}

function rememberView() {
  const enabled = document.body.classList.toggle('compact');
  localStorage.setItem('pocket-list.compact', String(enabled));
  compact.setAttribute('aria-pressed', String(enabled));
}

archive.addEventListener('click', onArchive);
compact.addEventListener('click', rememberView);
const compactInitially = localStorage.getItem('pocket-list.compact') === 'true';
document.body.classList.toggle('compact', compactInitially);
compact.setAttribute('aria-pressed', String(compactInitially));
loadItems().catch(() => {
  status.textContent = 'Could not load the list.';
});
