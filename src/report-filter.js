const filter = document.getElementById('filter');
const cards = Array.from(document.querySelectorAll('.feature'));
const matches = document.getElementById('matches');
const empty = document.getElementById('empty');

filter.addEventListener('input', () => {
  const query = filter.value.trim().toLowerCase();
  let visible = 0;
  for (const card of cards) {
    card.hidden = !card.dataset.search.includes(query);
    if (!card.hidden) visible++;
  }
  matches.textContent = visible + (visible === 1 ? ' group' : ' groups');
  empty.hidden = visible > 0;
});
