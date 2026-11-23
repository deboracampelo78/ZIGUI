import { useSyncExternalStore } from "react";

import { storageService } from "../storage/storageService";

const subscribe = (cb: () => void) => storageService.subscribe(cb);
const snapshot = () => storageService.countToday();

/** "ZIGUIs hoje", sempre atualizado (inclusive após migrar/sincronizar com a conta). */
export function useZiguiCount(): number {
  return useSyncExternalStore(subscribe, snapshot);
}
