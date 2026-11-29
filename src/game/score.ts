/** 0 = you, 1 = the computer. */
export type Who = 0 | 1;

const NAMES = ["0", "15", "30", "40"];

/** Full tennis scoring: points, games (deuce/advantage), sets to 6 with a tiebreak at 6–6. */
export class Score {
  points: [number, number] = [0, 0];
  games: [number, number] = [0, 0];
  sets: [number, number] = [0, 0];
  setHistory: [number, number][] = [];
  tiebreak = false;
  server: Who = 0;
  private tbFirstServer: Who = 0;
  winner: Who | null = null;

  constructor(public bestOf: 1 | 3) {}

  /** Adds a point. Returns what it completed. */
  point(w: Who): "point" | "game" | "set" | "match" {
    const o = (1 - w) as Who;
    this.points[w]++;
    const p = this.points;
    if (this.tiebreak) {
      if (p[w] >= 7 && p[w] - p[o] >= 2) return this.winGame(w);
      // Tiebreak serve: one point, then two each.
      if ((p[0] + p[1]) % 2 === 1) this.server = (1 - this.server) as Who;
      return "point";
    }
    if (p[w] >= 4 && p[w] - p[o] >= 2) return this.winGame(w);
    return "point";
  }

  private winGame(w: Who): "game" | "set" | "match" {
    const o = (1 - w) as Who;
    const wasTb = this.tiebreak;
    this.games[w]++;
    this.points = [0, 0];
    this.server = wasTb ? ((1 - this.tbFirstServer) as Who) : ((1 - this.server) as Who);
    this.tiebreak = false;
    const g = this.games;
    if (wasTb || (g[w] >= 6 && g[w] - g[o] >= 2)) {
      this.sets[w]++;
      this.setHistory.push([g[0], g[1]]);
      this.games = [0, 0];
      if (this.sets[w] > this.bestOf / 2) {
        this.winner = w;
        return "match";
      }
      return "set";
    }
    if (g[0] === 6 && g[1] === 6) {
      this.tiebreak = true;
      this.tbFirstServer = this.server;
    }
    return "game";
  }

  /** True when the next serve goes from the right (deuce court). */
  deuceCourt() {
    return (this.points[0] + this.points[1]) % 2 === 0;
  }

  /** What the umpire says before a serve, server's score first. */
  call(): string {
    const [a, b] = this.points;
    if (this.tiebreak) return `Tiebreak ${this.server === 0 ? `${a}-${b}` : `${b}-${a}`}`;
    if (a === 0 && b === 0) return this.games[0] + this.games[1] === 0 && this.setHistory.length === 0 ? "Ξεκινάμε!" : "";
    if (a >= 3 && b >= 3) {
      if (a === b) return "Ίσα (deuce)";
      return `Πλεονέκτημα ${a > b ? "για σένα" : "υπολογιστή"}`;
    }
    const s = this.server === 0 ? [a, b] : [b, a];
    if (s[0] === s[1]) return `${NAMES[s[0]]} όλα`;
    return `${NAMES[s[0]]}-${NAMES[s[1]]}`;
  }

  /** The call in words, for the umpire's voice. */
  spoken(names: [string, string] = ["εσύ", "υπολογιστής"]): string {
    const W = ["μηδέν", "δεκαπέντε", "τριάντα", "σαράντα"];
    const [a, b] = this.points;
    if (this.tiebreak) return this.server === 0 ? `${a}, ${b}` : `${b}, ${a}`;
    if (a === 0 && b === 0) return "";
    if (a >= 3 && b >= 3) {
      if (a === b) return "Ίσα";
      return `Πλεονέκτημα, ${a > b ? names[0] : names[1]}`;
    }
    const s = this.server === 0 ? [a, b] : [b, a];
    if (s[0] === s[1]) return `${W[s[0]]} όλα`;
    return `${W[s[0]]}, ${W[s[1]]}`;
  }

  pointLabel(w: Who): string {
    const p = this.points;
    if (this.tiebreak) return String(p[w]);
    if (p[0] >= 3 && p[1] >= 3) {
      if (p[0] === p[1]) return "40";
      return p[w] > p[1 - w] ? "AD" : "";
    }
    return NAMES[Math.min(3, p[w])];
  }

  gamesText() {
    return `games ${this.games[0]}-${this.games[1]}${this.setHistory.length ? ` · σετ ${this.sets[0]}-${this.sets[1]}` : ""}`;
  }

  setsText() {
    return this.setHistory.map((s) => `${s[0]}-${s[1]}`).join(", ");
  }
}
