import { loggedIn, createDuel, prepareDuelChallenge, claimPartyRoom } from './server.js';
import { copyText } from './transport.js';
import { inTelegram, shareMessage, shareLink, duelLink, partyLink, raidLink } from '../platform/telegram.js';
import { savedTurnMs, turnTimeLabel } from './duelTime.js';

/**
 * Одно приглашение на всё: шахматная партия. Позвал — и ушёл: друг
 * открывает карточку когда угодно и ходит первым, бот пишет «твой ход».
 * Новичку по такой ссылке — коробка, как по реферальной (server/shop.mjs).
 *
 * Срок хода (net/duelTime.js) — в тексте ссылки; карточку Telegram пишет
 * сервер по сроку самой дуэли (server/bot/inline.mjs).
 *
 * Экспорты: chessShareText(turnMs) (собирает ключ перевода src/i18n/en.js
 * «Зову на дуэль в Smiles ⚔️ Ходим по очереди, на ход — {0}. Твой ход
 * первый» — ни символа не менять без словаря), shareChessInvite (MenuScene),
 * inviteToChess (GameScene), shareParty — позвать в «Лобби» (menu/party.js,
 * GameScene), shareRaid — место по ссылке в «Пати на босса» (menu/raid.js,
 * game/duelUi.js).
 */
export const chessShareText = (turnMs) => `Зову на дуэль в Smiles ⚔️ Ходим по очереди, на ход — ${turnTimeLabel(turnMs)}. Твой ход первый`;

/**
 * Отправить вызов-ссылку: карточкой в Telegram, иначе ссылкой, иначе в буфер.
 * turnMs — срок хода этой дуэли (для текста ссылки).
 * @returns {Promise<boolean>}
 */
export async function shareChessInvite(code, turnMs) {
  const link = duelLink(code);
  if (inTelegram()) {
    const id = await prepareDuelChallenge(code, link);
    if (shareMessage(id)) return true;
  }
  if (shareLink(link, chessShareText(turnMs))) return true;
  copyText(link);
  return false;
}

/**
 * Позвать на шахматную партию: незанятый вызов (у игрока он один на срок;
 * срок — последний выбранный) и карточка в выбор чата. Без входа партии нет — вернёт null; отказ сервера
 * (createDuel) — исключением ApiError.
 * @returns {Promise<{duel: object, shared: boolean} | null>}
 */
export async function inviteToChess() {
  if (!loggedIn()) return null;
  const duel = await createDuel({ link: true, theyFirst: true, turnMs: savedTurnMs() });
  const shared = await shareChessInvite(duel.code, duel.turnMs);
  return { duel, shared };
}

/**
 * Позвать в «Лобби» (живой бой на 3–4, net/party.js): ссылка
 * startapp=party_КОД выбором чата в Telegram, снаружи — в буфер обмена.
 * Сервер запоминает поделившегося хозяином кода (claimPartyRoom): новичок
 * по ссылке — ему приведённым другом.
 * Текст — ключ перевода «Заходи в лобби Smiles! Код {0}».
 * @returns {Promise<boolean>} true — ушло в чат, false — ссылка скопирована
 */
export async function shareParty(room) {
  // Хозяин ссылки — для подарка за приведённого друга; ждать ответа не нужно
  claimPartyRoom(room);
  const link = partyLink(room);
  if (shareLink(link, `Заходи в лобби Smiles! Код ${room}`)) return true;
  copyText(link);
  return false;
}

/**
 * Позвать на босса ссылкой (server/raids.mjs: место по ссылке занимает тот, кто
 * первым откроет). boss — имя босса. @returns {boolean} true — ушло в чат, false — скопировано
 */
export function shareRaid(code, boss) {
  const link = raidLink(code);
  if (shareLink(link, `Идём на босса в Smiles 👹 ${boss} один не сдастся — ходим по очереди, когда удобно`)) return true;
  copyText(link);
  return false;
}
