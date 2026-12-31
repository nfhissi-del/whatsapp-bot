// Finds the whole song on SoundCloud: the right title, not a clip, remix or cover.
import { execFile } from 'child_process';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import ffmpeg from 'ffmpeg-static';

import { fetchMedia, ytdlp } from './download.js';

const run = promisify(execFile);
const MIN_SECONDS = 90;
const MAX_SECONDS = 12 * 60;
const OTHER_VERSION = /remix|cover|edit|live|karaoke|instrumental|slowed|sped|nightcore|8d|mashup|ريمكس|كاريوكي|بطيء|مسرع/i;

const words = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .split(/[^\p{L}\p{N}]+/u).map(w => w.replace(/^ال/, '')).filter(w => w.length > 1);

// The tracks that may be the song, best first. song is what Apple's catalogue found, if anything
export function rank(tracks, query, song) {
  const has = (text, wanted) => wanted.length > 0 && wanted.every(w => text.includes(w));
  const typed = words(query);
  const official = song ? words(`${song.artistName} ${song.trackName}`) : [];
  const length = song?.trackTimeMillis / 1000;
  return tracks
    .filter(t => t.duration >= MIN_SECONDS && t.duration <= MAX_SECONDS)
    .filter(t => !OTHER_VERSION.test(t.title) || OTHER_VERSION.test(query))
    .map((t, i) => {
      const text = words(`${t.title} ${t.uploader}`).join(' ');
      const exact = has(text, official);
      const close = length && Math.abs(t.duration - length) <= 10;
      return { ...t, matched: exact, score: has(text, typed) || exact ? 1 + (exact ? 2 : 0) + (close ? 2 : 0) - i / 100 : 0 };
    })
    .filter(t => t.score > 0)
    .sort((a, b) => b.score - a.score);
}

async function search(query) {
  const { stdout } = await run(await ytdlp(), ['--ignore-config', '--no-warnings', '--no-cache-dir', '--flat-playlist', '-J', '--', `scsearch10:${query}`], { timeout: 90_000, maxBuffer: 16 * 1024 * 1024 });
  return JSON.parse(stdout).entries ?? [];
}

// What the file really lasts, as some tracks only give a preview
async function seconds(path) {
  const output = await run(ffmpeg, ['-hide_banner', '-i', path], { timeout: 30_000 }).catch(err => err);
  const [, h, m, s] = output.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/) ?? [0, 0, 0, 0];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

// { audio, title, artist, seconds, matched }, or null when no full copy was found
export async function fullSong(query, song) {
  let found = rank(await search(query), query, song);
  if (!found.length && song) found = rank(await search(`${song.artistName} ${song.trackName}`), query, song);
  for (const track of found.slice(0, 3)) {
    const dir = await mkdtemp(join(tmpdir(), 'song-'));
    try {
      const { path } = await fetchMedia(track.url, 'soundcloud', true, dir);
      const length = await seconds(path);
      if (length < MIN_SECONDS) continue;
      return { audio: await readFile(path), title: track.title, artist: track.matched ? song.artistName : track.uploader, seconds: Math.round(length), matched: track.matched };
    } catch (err) {
      console.log('Song source error:', err.message.slice(0, 200));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return null;
}
