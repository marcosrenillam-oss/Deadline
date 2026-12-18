/**
 * SALA EN TIEMPO REAL para jugar en pareja (servidor DEADLINE, D-083).
 *
 * Transporta los mismos códigos firmados del modo sin servidor (invitación,
 * aceptación, informes, propuesta, respuesta): la sala no los lee, solo los
 * reparte. Si se corta la conexión, reintenta; al volver recibe lo que se
 * perdió (cursor guardado en el dispositivo). Sin red, siempre queda pegar
 * los códigos a mano.
 */
import { serverUrl } from '../platform/server.ts';

export type RoomStatus = 'connecting' | 'online' | 'offline';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}
export const normalizeRoomCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

const cursorKey = (room: string, client: string) => `deadline:room:${room}:${client}`;
// Lo pendiente de enviar se guarda en el dispositivo: una firma no se pierde
// aunque la conexión estuviera caída al firmar o la pantalla se cierre.
const outKey = (room: string, client: string) => `deadline:room-out:${room}:${client}`;

export class RoomLink {
  private ws: WebSocket | null = null;
  private closed = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  status: RoomStatus = 'connecting';

  constructor(
    readonly room: string,
    private readonly client: string,
    private readonly onCode: (code: string) => void,
    private readonly onStatus: (s: RoomStatus, peers?: number) => void = () => undefined,
  ) {
    addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.wake);
    this.open();
  }

  private get queue(): string[] {
    try {
      return JSON.parse(localStorage.getItem(outKey(this.room, this.client)) ?? '[]') as string[];
    } catch {
      return this.memQueue;
    }
  }
  private set queue(q: string[]) {
    this.memQueue = q;
    try {
      if (q.length) localStorage.setItem(outKey(this.room, this.client), JSON.stringify(q));
      else localStorage.removeItem(outKey(this.room, this.client));
    } catch {
      /* sin almacenamiento: queda en memoria */
    }
  }
  private memQueue: string[] = [];

  /** Al volver a la app (iOS corta la conexión en segundo plano) se reconecta ya, sin esperar. */
  private hiddenAt = 0;
  private wake = () => {
    if (this.closed) return;
    if (document.visibilityState === 'hidden') {
      this.hiddenAt = Date.now();
      return;
    }
    // Tras un rato en segundo plano, iOS deja conexiones que parecen abiertas pero ya no reciben: se rehace.
    const stale = this.hiddenAt && Date.now() - this.hiddenAt > 5000;
    this.hiddenAt = 0;
    if (!stale && this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const old = this.ws;
    this.ws = null;
    old?.close();
    clearTimeout(this.timer);
    this.retry = 0;
    this.open();
  };

  private flush() {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    for (const code of this.queue) ws.send(JSON.stringify({ kind: 'code', code }));
    this.queue = [];
  }

  private get after(): number {
    try {
      return Number(localStorage.getItem(cursorKey(this.room, this.client)) ?? '0') || 0;
    } catch {
      return 0;
    }
  }
  private set after(v: number) {
    try {
      localStorage.setItem(cursorKey(this.room, this.client), String(v));
    } catch {
      /* sin almacenamiento: se reciben de nuevo y se descartan como repetidos */
    }
  }

  private setStatus(s: RoomStatus, peers?: number) {
    this.status = s;
    this.onStatus(s, peers);
  }

  private open() {
    if (this.closed) return;
    this.setStatus('connecting');
    const url = `${serverUrl().replace(/^http/, 'ws')}/v1/room/${this.room}?client=${encodeURIComponent(this.client)}&after=${this.after}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      return this.later();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setStatus('online');
      this.flush();
    };
    ws.onmessage = (e) => {
      let m: { id?: number; kind?: string; code?: string; peers?: number; from?: string };
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.kind === 'hello' && m.from === 'room') this.setStatus('online', m.peers);
      if (m.kind === 'hello' && m.from !== 'room') this.setStatus('online', 2);
      if (m.kind === 'code' && m.code) {
        if (m.id && m.id > this.after) this.after = m.id;
        this.onCode(m.code);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.later();
    };
    ws.onerror = () => ws.close();
  }

  private later() {
    if (this.closed) return;
    this.setStatus('offline');
    const wait = Math.min(15000, 1000 * 2 ** this.retry++);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.open(), wait);
  }

  /** Envía un código al compañero; si no hay conexión, sale en cuanto vuelva. */
  send(code: string) {
    this.queue = [...this.queue, code];
    this.flush();
  }

  /** Cierra la conexión. Lo que no se pudo enviar sigue guardado y sale con la próxima conexión a la sala. */
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    removeEventListener('online', this.wake);
    document.removeEventListener('visibilitychange', this.wake);
    this.ws?.close();
  }
}
