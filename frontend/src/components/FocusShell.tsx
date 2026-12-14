import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import DownloadButton from "./DownloadButton";

/** Moldura das telas de foco (sem topo/menu): só um "×" discreto para sair. */
export default function FocusShell({ title, children, onExit, onShare, immersive = false, background }: {
  title: string;
  children: ReactNode;
  onExit?: () => void;
  /** Mostra o botão "Enviar" no topo. */
  onShare?: () => void;
  /** Tela noturna com um fundo (ex.: canvas) atrás da interface. */
  immersive?: boolean;
  background?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <div className={`screen focus${immersive ? " focus--immersive" : ""}`}>
      {background}
      <header className="focus__top">
        <span className="focus__title">{title}</span>
        <div className="focus__actions">
          <DownloadButton compact />
          {onShare && (
            <button className="focus__share" onClick={onShare} aria-label="Enviar este ZIGUI para alguém">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Enviar
            </button>
          )}
          <button className="focus__exit" aria-label="Sair" onClick={onExit ?? (() => navigate("/"))}>×</button>
        </div>
      </header>
      <main className="focus__main">{children}</main>
    </div>
  );
}

export function TimeBar({ elapsed, total }: { elapsed: number; total: number }) {
  const pct = Math.min(100, (elapsed / total) * 100);
  return (
    <div className="timebar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.round(elapsed)}>
      <div className="timebar__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}
