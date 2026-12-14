import { useDownloadApp } from "./useDownloadApp";

/** Botão chamativo "Baixar no celular". Some sozinho quando o app já está instalado. */
export default function DownloadButton({ compact = false }: { compact?: boolean }) {
  const app = useDownloadApp();
  if (!app.visible) return null;
  return (
    <button
      className={`download-btn${compact ? " download-btn--compact" : ""}`}
      onClick={() => void app.download()}
      aria-label="Baixar no celular"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <rect x="6" y="2.5" width="12" height="19" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 7v7m-3-3 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="download-btn__label">Baixar no celular</span>
    </button>
  );
}
