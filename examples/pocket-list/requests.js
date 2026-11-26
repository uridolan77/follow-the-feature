export async function archiveItem(id) {
  const response = await fetch(
    '/api/items/' + encodeURIComponent(id) + '/archive',
    { method: 'POST' },
  );
  if (!response.ok) throw new Error('Archive failed');
  return response.json();
}
