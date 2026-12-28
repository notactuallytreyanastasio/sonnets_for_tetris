import { renderBoard } from "./render.js";
import type { GameState } from "./types.js";
import type { DuetDecision } from "./duet.js";

function width(text: string): number {
  return Array.from(text).reduce((n, c) => n + (/[\p{Script=Han}\u3000-\u303f\uff01-\uff60]/u.test(c) ? 2 : 1), 0);
}

function wrap(text: string, size: number): string[] {
  const rows: string[] = [];
  let row = "";
  for (const c of text) {
    if (width(row + c) > size) {
      const cut = c !== " " && row.lastIndexOf(" ") > 0 ? row.lastIndexOf(" ") : row.length;
      rows.push(row.slice(0, cut));
      row = row.slice(cut).trimStart();
    }
    if (row || c !== " ") row += c;
  }
  rows.push(row.trimEnd());
  return rows;
}

export function bilingualFrame(state: GameState, seed: number, decision: Pick<DuetDecision, "skyline" | "placementId" | "firstTiedId"> & { verse: { text: string } } | null,
  english: string[], columns = 80): string {
  const gap = columns >= 85 ? "  " : " ";
  const size = Math.max(20, Math.min(44, Math.floor((columns - 21) / 2) - gap.length));
  const left: string[] = [], right: string[] = [];
  const chinese = decision?.verse.text.split("\n") ?? ["…"];
  chinese.forEach((line, i) => {
    const a = wrap(line, size), b = wrap(english[i] ?? "", size);
    for (let j = 0; j < Math.max(a.length, b.length); j++) {
      left.push(a[j] ?? ""); right.push(b[j] ?? "");
    }
  });
  const board = renderBoard(state).split("\n");
  const pad = (s: string): string => " ".repeat(size - width(s)) + s;
  const rows = [`SONNETS FOR TETRIS   Seed ${seed}   Pieces ${state.piecesLocked}   Lines ${state.lines}   Score ${state.score}`,
    pad("中文 · DAUGHTER") + gap + "┌───────────────────┐" + gap + "ENGLISH · OPUS-MT"];
  const offset = Math.max(0, Math.floor((board.length - left.length) / 2));
  for (let i = 0; i < Math.max(board.length, left.length); i++) {
    const row = board[i];
    const middle = row === undefined ? " ".repeat(21) : "│" + [...row].join(" ") + "│";
    rows.push(pad(left[i - offset] ?? "") + gap + middle + gap + (right[i - offset] ?? ""));
  }
  const status = decision === null ? "Loading…" : decision.placementId === decision.firstTiedId
    ? "First maximum" : "Poetry broke the tie";
  rows.push(pad(decision?.skyline ?? "") + gap + "└───────────────────┘" + gap + status,
    "# settled   @ falling   + landing   Ctrl-C to stop");
  return rows.join("\n");
}
