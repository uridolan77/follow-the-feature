import { readFile, writeFile } from 'node:fs/promises';

export async function readItems(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return [{ id: '1', title: 'A Field Guide to Footpaths', archived: false }];
  }
}

export async function archiveInStore(file, id) {
  const items = await readItems(file);
  const item = items.find((row) => row.id === id);
  if (!item) return null;
  item.archived = true;
  await writeFile(file, JSON.stringify(items) + '\n');
  return item;
}
