/**
 * storageService — único ponto de leitura/escrita das sessões de ZIGUI (e seus check-ins).
 *
 * - Modo anônimo: tudo fica no localStorage do aparelho (funciona offline).
 * - Modo conta (logado com Google): o aparelho continua sendo a primeira gravação (rápido e
 *   offline), e cada sessão fica marcada como "pendente" até o servidor confirmar o envio.
 * - Ao entrar com Google, as sessões anônimas são MOVIDAS para a área da conta (primeiro grava
 *   na conta, depois limpa a anônima) e enviadas ao servidor. Cada sessão tem um id gerado no
 *   aparelho, então reenviar nunca duplica — nada se perde se a rede cair no meio.
 *
 * O texto do Despejo Relâmpago nunca passa por aqui: só o micro-passo escolhido.
 */
import { api, type ApiZiguiSession, type ZiguiCheckin, type ZiguiMode, type ZiguiState } from "../api";

export interface ZiguiSession {
  id: string;
  mode: ZiguiMode;
  state: ZiguiState | null;
  startedAt: string; // ISO (UTC)
  plannedSeconds: number;
  durationSeconds: number;
  completed: boolean;
  checkin: ZiguiCheckin | null;
  nextStep: string | null;
}

interface StoredSession extends ZiguiSession {
  /** false = ainda não confirmado pelo servidor (só existe no modo conta). */
  synced?: boolean;
}

type Scope = { kind: "anonymous" } | { kind: "account"; userId: string };
type Listener = () => void;

const PREFIX = "zigui:v1";
const ANON_KEY = `${PREFIX}:anon:sessions`;
const accountKey = (userId: string) => `${PREFIX}:user:${userId}:sessions`;
const MAX_LOCAL = 1000; // mantém o localStorage pequeno
const PULL_DAYS = 30;
const SYNC_BATCH = 200; // igual ao limite da API

// ---------- localStorage seguro (pode falhar em aba anônima / armazenamento cheio) ----------
const memoryFallback = new Map<string, string>();

function readList(key: string): StoredSession[] {
  try {
    const raw = window.localStorage.getItem(key) ?? memoryFallback.get(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as StoredSession[]) : [];
  } catch {
    const raw = memoryFallback.get(key);
    return raw ? (JSON.parse(raw) as StoredSession[]) : [];
  }
}

function writeList(key: string, list: StoredSession[]): void {
  const trimmed = [...list]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, MAX_LOCAL);
  const raw = JSON.stringify(trimmed);
  memoryFallback.set(key, raw);
  try {
    window.localStorage.setItem(key, raw);
  } catch {
    /* sem localStorage: segue só em memória nesta aba */
  }
}

function removeKey(key: string): void {
  memoryFallback.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function upsert(list: StoredSession[], item: StoredSession): StoredSession[] {
  const i = list.findIndex((s) => s.id === item.id);
  if (i === -1) return [item, ...list];
  const copy = [...list];
  copy[i] = item;
  return copy;
}

// ---------- conversão aparelho <-> API ----------
const toApi = (s: ZiguiSession): ApiZiguiSession => ({
  client_id: s.id,
  state: s.state,
  mode: s.mode,
  started_at: s.startedAt,
  planned_seconds: s.plannedSeconds,
  duration_seconds: s.durationSeconds,
  completed: s.completed,
  checkin: s.checkin,
  next_step: s.nextStep,
});

const fromApi = (s: ApiZiguiSession): StoredSession => ({
  id: s.client_id,
  state: s.state,
  mode: s.mode,
  startedAt: new Date(s.started_at).toISOString(),
  plannedSeconds: s.planned_seconds,
  durationSeconds: s.duration_seconds,
  completed: s.completed,
  checkin: s.checkin,
  nextStep: s.next_step,
  synced: true,
});

export function newSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function isToday(iso: string, now = new Date()): boolean {
  const d = new Date(iso);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

// ---------- serviço ----------
class StorageService {
  private scope: Scope = { kind: "anonymous" };
  private listeners = new Set<Listener>();
  private flushing: Promise<void> | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => void this.flush());
      // Outra aba gravou: atualiza o contador desta.
      window.addEventListener("storage", (e) => {
        if (e.key === this.key()) this.emit();
      });
    }
  }

  private key(): string {
    return this.scope.kind === "account" ? accountKey(this.scope.userId) : ANON_KEY;
  }

  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get isAccount(): boolean {
    return this.scope.kind === "account";
  }

  getSessions(): ZiguiSession[] {
    return readList(this.key()).map(({ synced: _ignored, ...s }) => s);
  }

  /** Quantidade de ZIGUIs feitos hoje (no fuso do aparelho). */
  countToday(): number {
    return readList(this.key()).filter((s) => isToday(s.startedAt)).length;
  }

  pendingCount(): number {
    return this.scope.kind === "account" ? readList(this.key()).filter((s) => s.synced === false).length : 0;
  }

  /** Cria ou atualiza uma sessão (ex.: salva ao fim do timer e de novo com o check-in). */
  saveSession(session: ZiguiSession): void {
    const key = this.key();
    const stored: StoredSession = this.scope.kind === "account" ? { ...session, synced: false } : { ...session };
    writeList(key, upsert(readList(key), stored));
    this.emit();
    if (this.scope.kind === "account") void this.flush();
  }

  /** Volta para o modo anônimo (logout ou sessão expirada). */
  useAnonymous(): void {
    this.scope = { kind: "anonymous" };
    this.emit();
  }

  /**
   * Entra no modo conta: migra as sessões anônimas deste aparelho para a conta,
   * envia o que estiver pendente e baixa o histórico recente da conta.
   */
  async useAccount(userId: string): Promise<void> {
    this.scope = { kind: "account", userId };
    const target = accountKey(userId);

    const anonymous = readList(ANON_KEY);
    if (anonymous.length > 0) {
      let merged = readList(target);
      for (const s of anonymous) merged = upsert(merged, { ...s, synced: false });
      writeList(target, merged); // 1º grava na conta…
      removeKey(ANON_KEY); // …só depois limpa a área anônima
    }
    this.emit();

    await this.flush();
    await this.pull(userId);
  }

  /** Antes de sair: tenta enviar o que falta. Só apaga o cache local se tudo foi enviado. */
  async prepareLogout(): Promise<void> {
    if (this.scope.kind !== "account") return;
    const { userId } = this.scope;
    await this.flush();
    if (readList(accountKey(userId)).every((s) => s.synced !== false)) removeKey(accountKey(userId));
  }

  /** Conta excluída: apaga os dados dela deste aparelho. */
  forgetAccount(userId: string): void {
    removeKey(accountKey(userId));
  }

  /** Envia as sessões pendentes (uma por vez, mesmo se chamado várias vezes seguidas). */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.doFlush().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async doFlush(): Promise<void> {
    if (this.scope.kind !== "account") return;
    const key = accountKey(this.scope.userId);
    const pending = readList(key).filter((s) => s.synced === false);
    for (let i = 0; i < pending.length; i += SYNC_BATCH) {
      const batch = pending.slice(i, i + SYNC_BATCH);
      try {
        await api.post("/zigui/sessions/sync", { sessions: batch.map(toApi) });
      } catch {
        return; // offline ou sessão expirada: continua pendente e tenta de novo depois
      }
      if (this.key() !== key) return; // trocou de conta no meio
      // Marca como enviado só se não mudou desde o envio (ex.: check-in chegou no meio).
      let list = readList(key);
      for (const sent of batch) {
        const current = list.find((s) => s.id === sent.id);
        if (current && JSON.stringify({ ...current, synced: false }) === JSON.stringify(sent)) {
          list = upsert(list, { ...current, synced: true });
        }
      }
      writeList(key, list);
    }
    this.emit();
    if (readList(key).some((s) => s.synced === false) && navigator.onLine) {
      // Algo mudou durante o envio: manda de novo.
      window.setTimeout(() => void this.flush(), 500);
    }
  }

  private async pull(userId: string): Promise<void> {
    const since = new Date(Date.now() - PULL_DAYS * 24 * 3600 * 1000).toISOString();
    try {
      const { items } = await api.get<{ items: ApiZiguiSession[] }>(
        `/zigui/sessions?since=${encodeURIComponent(since)}&limit=500`,
      );
      if (this.key() !== accountKey(userId)) return;
      let list = readList(accountKey(userId));
      for (const remote of items) {
        const local = list.find((s) => s.id === remote.client_id);
        if (!local || local.synced !== false) list = upsert(list, fromApi(remote)); // pendente local vence
      }
      writeList(accountKey(userId), list);
      this.emit();
    } catch {
      /* offline: segue com o que está no aparelho */
    }
  }
}

export const storageService = new StorageService();
