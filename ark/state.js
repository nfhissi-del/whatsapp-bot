// TITAN ARK's own file: everything the game remembers, kept beside the bot's other data.
import { copyFile, readFile, rename, writeFile } from 'fs/promises';

export const ARK_FILE = './session/titan-ark.json';

let loading;
let saving = Promise.resolve();
let backupDay;

// A damaged file is an error, never a fresh start over everyone's island
export function loadArk() {
  loading ??= readFile(ARK_FILE, 'utf8')
    .then(JSON.parse)
    .catch(err => {
      if (err.code === 'ENOENT') return { worlds: {} };
      loading = undefined;
      throw err;
    });
  return loading;
}

// One write at a time, written aside first so a restart can't leave half a file
export function saveArk(db) {
  saving = saving.then(async () => {
    await writeFile(`${ARK_FILE}.tmp`, JSON.stringify(db));
    // The first save of a day keeps yesterday's file as a backup
    const day = new Date().toISOString().slice(0, 10);
    if (backupDay !== day) {
      await copyFile(ARK_FILE, `${ARK_FILE}.bak`).catch(err => { if (err.code !== 'ENOENT') throw err; });
      backupDay = day;
    }
    await rename(`${ARK_FILE}.tmp`, ARK_FILE);
  }).catch(err => console.log('TITAN ARK save error:', err.message));
  return saving;
}

// Forgets what was read, as a restart does
export async function reloadArk() {
  await saving;
  loading = undefined;
}

// Every chat is its own island
export function worldOf(db, chat) {
  db.worlds[chat] ??= { players: {}, tribes: {}, nextTribe: 1, war: null, pairs: {}, tournament: null, champions: [], off: false };
  return db.worlds[chat];
}
