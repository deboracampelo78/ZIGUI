/**
 * Camada de usuário e plano. "Use sem login primeiro; entre com Google para sincronizar
 * ou acessar recursos Pro."
 *
 * - Anônimo: { isAuthenticated: false, plan: "free", user: null } — nada é bloqueado.
 * - Logado: user = { id, name, email, avatar, plan }.
 *
 * O login em si é o fluxo que já existia: o botão do Google devolve uma credencial, o
 * backend confere em POST /auth/google e grava a sessão em cookie httpOnly.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api, ApiError, UNAUTHORIZED_EVENT, type ApiProfile, type ApiUser, type Plan } from "../api";
import { storageService } from "../storage/storageService";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  plan: Plan;
}

export interface UserSession {
  user: SessionUser | null;
  isAuthenticated: boolean;
  plan: Plan;
  /** true só enquanto verifica, ao abrir o app, se já existe uma sessão. */
  loading: boolean;
  loginWithGoogle: (credential: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const SessionContext = createContext<UserSession | null>(null);

async function loadUser(base?: ApiUser): Promise<SessionUser> {
  const [u, profile] = await Promise.all([
    base ? Promise.resolve(base) : api.get<ApiUser>("/auth/me"),
    api.get<ApiProfile>("/me/profile").catch(() => null),
  ]);
  return {
    id: u.id,
    email: u.email,
    name: profile?.display_name?.trim() || u.email.split("@")[0],
    avatar: profile?.avatar_url ?? null,
    plan: u.plan ?? "free",
  };
}

export function UserSessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const enterAccount = useCallback((u: SessionUser) => {
    setUser(u);
    // Migra os ZIGUIs anônimos deste aparelho para a conta (em segundo plano).
    void storageService.useAccount(u.id);
  }, []);

  const leaveAccount = useCallback(() => {
    setUser(null);
    storageService.useAnonymous();
  }, []);

  // Ao abrir: se já existe sessão válida, entra direto; senão segue anônimo, sem bloquear.
  useEffect(() => {
    loadUser()
      .then(enterAccount)
      .catch((e) => {
        if (!(e instanceof ApiError && (e.status === 401 || e.status === 0))) console.error(e);
      })
      .finally(() => setLoading(false));
  }, [enterAccount]);

  // Sessão expirou durante o uso: volta ao modo anônimo (o que estiver pendente fica guardado).
  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, leaveAccount);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, leaveAccount);
  }, [leaveAccount]);

  const loginWithGoogle = useCallback(
    async (credential: string) => {
      const u = await api.post<ApiUser>("/auth/google", { credential });
      enterAccount(await loadUser(u));
    },
    [enterAccount],
  );

  const logout = useCallback(async () => {
    await storageService.prepareLogout();
    await api.post("/auth/logout").catch(() => undefined);
    window.google?.accounts.id.disableAutoSelect();
    leaveAccount();
  }, [leaveAccount]);

  const deleteAccount = useCallback(async () => {
    if (!user) return;
    await api.post("/me/delete-account", { confirm: "EXCLUIR" });
    storageService.forgetAccount(user.id);
    window.google?.accounts.id.disableAutoSelect();
    leaveAccount();
  }, [user, leaveAccount]);

  const value = useMemo<UserSession>(
    () => ({
      user,
      isAuthenticated: user !== null,
      plan: user?.plan ?? "free",
      loading,
      loginWithGoogle,
      logout,
      deleteAccount,
    }),
    [user, loading, loginWithGoogle, logout, deleteAccount],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useAuth(): UserSession {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useAuth fora do UserSessionProvider");
  return ctx;
}
