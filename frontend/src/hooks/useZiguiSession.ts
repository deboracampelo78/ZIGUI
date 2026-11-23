import { useCallback, useRef } from "react";

import type { ZiguiMode, ZiguiState } from "../api";
import { newSessionId, storageService, type ZiguiSession } from "../storage/storageService";

/** Sessões com menos que isso (toque sem querer) não contam. */
export const MIN_SECONDS_TO_COUNT = 5;

/**
 * Guarda a sessão em andamento. `finish` grava ao fim do timer (ou ao encerrar);
 * `update` completa depois com check-in/micro-passo — mesma sessão, sem duplicar.
 */
export function useZiguiSession(mode: ZiguiMode, state: ZiguiState | null, plannedSeconds: number) {
  const session = useRef<ZiguiSession | null>(null);
  const startedAt = useRef(new Date().toISOString());

  const finish = useCallback(
    (durationSeconds: number, completed: boolean): boolean => {
      if (durationSeconds < MIN_SECONDS_TO_COUNT) return false;
      session.current = {
        id: newSessionId(),
        mode,
        state,
        startedAt: startedAt.current,
        plannedSeconds,
        durationSeconds: Math.round(durationSeconds),
        completed,
        checkin: null,
        nextStep: null,
      };
      storageService.saveSession(session.current);
      return true;
    },
    [mode, state, plannedSeconds],
  );

  const update = useCallback((changes: Partial<Pick<ZiguiSession, "checkin" | "nextStep">>) => {
    if (!session.current) return;
    session.current = { ...session.current, ...changes };
    storageService.saveSession(session.current);
  }, []);

  return { finish, update };
}
