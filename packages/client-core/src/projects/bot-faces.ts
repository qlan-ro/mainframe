import type { BotFace } from '@qlan-ro/mainframe-types';

/** In the order that settles a tie. The names are never shown. */
export const BOT_FACES = ['pip', 'nova', 'milo', 'dash', 'sunny'] as const satisfies readonly BotFace[];

/** The drawings, for any background. The room around each shape belongs to it. */
export const FACE_SVG: Record<BotFace, string> = {
  pip: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path fill="#1A70FC" d="M5 77Q6 65 10 43C12 34 18 29 28 28V19Q28 13 34 13H36Q42 13 42 19V28H59V19Q59 13 65 13H67Q73 13 73 19V28C84 29 89 35 91 45L95 77Q96 86 87 86H67Q63.5 86 63.5 82C63 74 59 70 50 70C41 70 36.5 74 36 82Q36 86 32 86H13Q4 86 5 77Z"/><g fill="#fff"><circle cx="61" cy="49" r="5.6"/><circle cx="77" cy="48" r="5.6"/></g></svg>',
  nova: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path fill="#FF2647" d="M42 11C47 1 55 2 60 11C69 29 70 30 88 37C98 41 98 49 89 55C70 67 69 67 60 88C55 98 46 99 41 88C32 71 32 70 13 64C2 60 3 51 12 45C31 33 32 34 42 11Z"/><g fill="#fff"><g transform="rotate(-5 54 43)"><ellipse cx="48" cy="46" rx="4.3" ry="7.2"/><ellipse cx="63" cy="40" rx="4.3" ry="7.2"/></g></g></svg>',
  milo: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path fill="#00AE88" d="M4 71C4 43 18 24 34 24Q44 24 51 34Q58 22 70 22C88 22 96 40 96 68Q96 78 89 78H82Q76 78 76 72C75 61 62 61 61 72Q60 78 55 78H48Q42 78 42 72C41 61 27 61 26 72Q25 78 19 78H11Q4 78 4 71Z"/><g fill="#fff"><circle cx="65" cy="44" r="5.2"/><circle cx="79" cy="42.5" r="5.2"/></g></svg>',
  dash: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path fill="#9329EE" d="M16 35L64 21C99 11 109 61 65 71L22 80C15 81 13 72 20 70L37 65C43 63 41 56 35 57L11 62C4 64 1 54 9 52L39 44C45 42 43 35 37 37L19 42C12 44 10 37 16 35Z"/><g fill="#fff"><g transform="rotate(10 73 41)"><ellipse cx="66" cy="44" rx="4.3" ry="7.5"/><ellipse cx="79" cy="37" rx="4.3" ry="7.5"/></g></g></svg>',
  sunny:
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path fill="#FC7205" d="M17 76C8 65 0 52 6 41C12 29 28 26 35 46C34 40 33.5 37 33.5 34C33.5 11 66.5 11 66.5 34C66.5 38 66 40 65 46C77 25 91 33 95 43C99 54 89 67 81 76Q76 81 71 81H28Q21 81 17 76Z"/><g fill="#fff"><path d="M33 65Q38.5 54 44 65M55 65Q60.5 54 66 65" fill="none" stroke="white" stroke-width="4.5" stroke-linecap="round"/></g></svg>',
};

/** A steady face for a bot whose worker gave it none that this app can read, such as a shared one. */
export function faceFromId(id: string): BotFace {
  let sum = 0;
  for (const char of id) sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  return BOT_FACES[sum % BOT_FACES.length]!;
}
