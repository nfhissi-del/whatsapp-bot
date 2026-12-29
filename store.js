// Everything the group features remember that is not money (money lives in points.js).
import { readFile, rename, writeFile } from 'fs/promises';

export const SOCIAL_FILE = './session/social.json';

let loading;
let saving = Promise.resolve();

// A damaged file is an error, never a fresh start over everyone's data
export function loadStore() {
  loading ??= readFile(SOCIAL_FILE, 'utf8')
    .then(JSON.parse)
    .catch(err => {
      if (err.code === 'ENOENT') return {};
      loading = undefined;
      throw err;
    });
  return loading;
}

export function saveStore(all) {
  saving = saving.then(async () => {
    await writeFile(`${SOCIAL_FILE}.tmp`, JSON.stringify(all));
    await rename(`${SOCIAL_FILE}.tmp`, SOCIAL_FILE);
  }).catch(err => console.log('Store save error:', err.message));
  return saving;
}

// The object at all[section][key], created empty when missing
export async function section(name, key) {
  const all = await loadStore();
  all[name] ??= {};
  all[name][key] ??= {};
  return { all, data: all[name][key] };
}
