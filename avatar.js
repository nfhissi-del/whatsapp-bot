// Builds the animated welcome sticker: the member's photo in a circle with a ring spinning around it.
import sharp from 'sharp';

const SIZE = 512;
const PHOTO = 432;
const FRAMES = 20;
const FRAME_MS = 60;
const MAX_BYTES = 500 * 1024; // WhatsApp's limit for animated stickers

const svg = body => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">${body}</svg>`);
const center = SIZE / 2;

// Shown when the member has no photo, or hides it from the bot
const placeholder = () => sharp(svg(`
  <rect width="${SIZE}" height="${SIZE}" fill="#54656f"/>
  <circle cx="${center}" cy="200" r="90" fill="#d1d7db"/>
  <ellipse cx="${center}" cy="440" rx="170" ry="130" fill="#d1d7db"/>`)).png().toBuffer();

// Members can be listed by a private id (LID), so try their phone id too.
// null when they have no photo, or hide it from the bot
export async function photoOf(sock, member) {
  for (const jid of [member.id, member.phoneNumber].filter(Boolean)) {
    try {
      const url = await sock.profilePictureUrl(jid, 'image', 10000);
      if (!url) continue;
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    } catch {
      // no photo we are allowed to see
    }
  }
  return null;
}

async function animate(photo) {
  const round = await sharp(photo)
    .resize(PHOTO, PHOTO)
    .ensureAlpha()
    .composite([{
      input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PHOTO}" height="${PHOTO}"><circle cx="${PHOTO / 2}" cy="${PHOTO / 2}" r="${PHOTO / 2}"/></svg>`),
      blend: 'dest-in'
    }])
    .png()
    .toBuffer();

  // Three arcs: a third of a turn looks the same as the start, so the loop is seamless
  const radius = 236;
  const length = 2 * Math.PI * radius;
  const frames = await Promise.all(Array.from({ length: FRAMES }, (_, i) =>
    sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: '#00000000' } })
      .composite([
        { input: round },
        { input: svg(`<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="#25d366"
            stroke-width="22" stroke-linecap="round" stroke-dasharray="${length / 3 * 0.7} ${length / 3 * 0.3}"
            transform="rotate(${i * 120 / FRAMES} ${center} ${center})"/>`) }
      ])
      .png()
      .toBuffer()
  ));

  let sticker;
  for (const quality of [80, 55, 30, 10]) {
    sticker = await sharp(frames, { join: { animated: true } })
      .webp({ quality, loop: 0, delay: Array(FRAMES).fill(FRAME_MS) })
      .toBuffer();
    if (sticker.length <= MAX_BYTES) break;
  }
  return sticker;
}

export async function stickerFrom(photo) {
  return animate(photo || await placeholder());
}
