/**
 * Клип последнего хода боя: «посмотри, как я победил (или проиграл)».
 *
 * Пишем каждый свой выстрел, а у соперника — когда у нас остался последний
 * боец (решает game/share.js _clipShot): им бой и может кончиться. Хранится
 * только последний записанный выстрел (last) — к концу боя это и есть
 * финальный. Холст снимается через captureStream + MediaRecorder: на iOS это
 * MP4, на Android обычно WebM — сервер перекодирует его в MP4.
 *
 * Экспорты: canClip, ClipRecorder (start на выстреле, finish в конце хода),
 * sendClipToChat (бот присылает клип в личку), saveClip (сайт без Telegram —
 * файлом; в Telegram — по ссылке), clipToStory.
 * Только побочный вывод: на симуляцию не влияет.
 *
 * Подводные камни:
 *   — у каждой записи свои куски: хвост прошлой дописывается, когда новая
 *     уже могла начаться;
 *   — файл уходит на сервер только по нажатию кнопки, не сам.
 */
import { tgApi, tgCan, haptic, inTelegram, requestWriteAccess } from './telegram.js';
import { uploadMedia, sendClip, loggedIn, trackStep } from '../net/server.js';
import { postStory, canStory } from './story.js';

const MAX_MS = 14_000;    // полёт, взрыв, падения; дальше — обрезаем (файл до 8 МБ)
const TAIL_MS = 1200;     // хвост после хода: видно, чем кончилось

function pickType() {
  const MR = globalThis.MediaRecorder;
  if (!MR?.isTypeSupported) return null;
  for (const t of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (MR.isTypeSupported(t)) return t;
  }
  return null;
}

/** Умеет ли браузер писать холст. */
export function canClip() {
  const c = globalThis.document?.querySelector('#game canvas');
  return Boolean(c?.captureStream && pickType());
}

export class ClipRecorder {
  constructor(canvas) {
    this.canvas = canvas;
    this.job = null;        // идущая запись
    this.closing = Promise.resolve();
    this.last = null;       // {blob, type, w, h, sec} — последний записанный выстрел
    this.dead = false;
  }

  /** Начать запись выстрела; key — номер хода: второй выстрел того же хода пишется дальше. */
  start(key) {
    if (this.job?.key === key || !canClip()) return;
    this.finish();
    const type = pickType();
    let rec;
    try {
      rec = new MediaRecorder(this.canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 2_500_000 });
    } catch { return; }
    const job = { key, rec, chunks: [], type: type.split(';')[0], at: performance.now() };
    rec.ondataavailable = (e) => { if (e.data?.size) job.chunks.push(e.data); };
    rec.start(250);
    job.cap = setTimeout(() => { if (this.job === job) this.finish(0); }, MAX_MS);
    this.job = job;
  }

  /** Ход кончился: дописать хвост. @returns {Promise} клип готов (last) */
  finish(tail = TAIL_MS) {
    const job = this.job;
    if (!job) return this.closing;
    this.job = null;
    clearTimeout(job.cap);
    this.closing = new Promise((resolve) => {
      const done = () => {
        job.rec.stream?.getTracks().forEach((t) => t.stop());
        if (!this.dead && job.chunks.length) {
          this.last = { blob: new Blob(job.chunks, { type: job.type }), type: job.type,
            w: this.canvas.width, h: this.canvas.height, sec: Math.max(1, Math.round((performance.now() - job.at) / 1000)) };
        }
        resolve();
      };
      setTimeout(() => {
        job.rec.onstop = done;
        try { job.rec.stop(); } catch { done(); }
      }, this.dead ? 0 : tail);
    });
    return this.closing;
  }

  destroy() {
    this.dead = true;
    this.finish(0);
    this.last = null;
  }
}

/** Клип уйдёт в личку от бота (в Telegram) или файлом (на сайте). */
export const clipByBot = () => inTelegram() && loggedIn();

/**
 * Попросить бота прислать клип в личку. Боту нельзя писать первым — Telegram
 * спросит разрешение, и пробуем ещё раз.
 * @returns {Promise<'ok'|'upload'|'closed'|'fail'>} closed — игрок не разрешил писать
 */
export async function sendClipToChat(clip, won) {
  clip.up ??= await uploadMedia(clip.blob);
  if (!clip.up) return 'upload';
  const file = new URL(clip.up.url).pathname.split('/').pop();
  const ask = (granted) => sendClip({ file, won, w: clip.w, h: clip.h, sec: clip.sec, granted });
  let r = await ask(false);
  if (r === 'closed' && await requestWriteAccess()) r = await ask(true);
  if (r === 'ok') { haptic('win'); trackStep('clip'); }
  return r;
}

/**
 * Отдать клип игроку: на сервер, потом «сохранить» (Telegram 8.0+) или
 * скачать файлом в браузере. @returns {Promise<{ok: boolean, url?: string, mp4?: boolean}>}
 */
export async function saveClip(clip) {
  if (!clip?.blob) return { ok: false };
  const tg = tgApi();
  if (tg && loggedIn()) {
    const up = (clip.up ??= await uploadMedia(clip.blob));
    if (!up) return { ok: false };
    const name = `smiles-${Date.now().toString(36)}.${up.ext}`;
    if (tgCan('downloadFile', '8.0')) {
      try {
        tg.downloadFile({ url: `${up.url}?dl=1`, file_name: name });
        haptic('win');
        trackStep('clip');
        return { ok: true, url: up.url, mp4: up.ext === 'mp4' };
      } catch { /* ниже — просто ссылка */ }
    }
    tg.openLink?.(up.url);
    return { ok: true, url: up.url, mp4: up.ext === 'mp4' };
  }
  // Обычный браузер: скачать файлом прямо из памяти
  const a = document.createElement('a');
  a.href = URL.createObjectURL(clip.blob);
  a.download = `smiles-clip.${clip.type === 'video/mp4' ? 'mp4' : 'webm'}`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  trackStep('clip');
  return { ok: true };
}

/** Клип — в сторис (только MP4: WebM Telegram в сторис не берёт). */
export async function clipToStory(clip) {
  if (!clip?.blob || !canStory()) return 'unsupported';
  const up = (clip.up ??= await uploadMedia(clip.blob));
  if (!up) return 'upload';
  if (up.ext !== 'mp4') return 'format';
  return postStory(up.url, { text: 'Мой выстрел в Smiles 💥 Сыграй со мной!' });
}
