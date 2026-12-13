import { useMemo, useRef, useState } from "react";

import { totalSeconds } from "../pulse/rhythms";
import { swatch, type StateConfig } from "../zigui";
import { canNativeShare, CHANNELS, copyMessage, nativeShare, shareContent, type ShareChannel } from "../share";
import { tap } from "./ui";

const ICONS: Record<ShareChannel["id"] | "teams" | "copy" | "more", string> = {
  whatsapp: "M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3Z",
  teams: "M9 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3 20v-4a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v4Zm14 0v-4c0-1-.3-2-1-2.8h2a3 3 0 0 1 3 3V20Z",
  email: "M3 6h18v12H3Zm0 0 9 7 9-7",
  copy: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1m2 4a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  more: "M5 12h.01M12 12h.01M19 12h.01",
};

const COLORS: Record<keyof typeof ICONS, string> = {
  whatsapp: "#25A85A", teams: "#5B5FC7", email: "#E2785A", copy: "#5B4BDB", more: "#6E6A86",
};

function Icon({ id }: { id: keyof typeof ICONS }) {
  const filled = id === "teams";
  return (
    <span className="share__icon" style={{ background: COLORS[id] }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="26" height="26">
        <path
          d={ICONS[id]}
          fill={filled ? "#fff" : "none"}
          stroke="#fff"
          strokeWidth={id === "more" ? 4 : filled ? 0 : 1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Conteúdo da janela "Enviar este ZIGUI": um toque por app. */
export default function ShareContentView({ config }: { config: StateConfig }) {
  const content = useMemo(() => shareContent(config), [config]);
  // Recado depois de copiar (some sozinho).
  const [notice, setNotice] = useState<{ from: "teams" | "copy"; text: string } | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);

  async function copy(from: "teams" | "copy") {
    tap(10);
    const ok = await copyMessage(content);
    setNotice({
      from,
      text: !ok
        ? "Não consegui copiar. Tente o botão de novo."
        : from === "teams"
          ? "Copiado! Abra a conversa no Teams e cole (Ctrl+V). Vai só o nome do ZIGUI, clicável."
          : "Copiado! Cole na conversa. No Teams e no e-mail vai só o nome do ZIGUI, clicável.",
    });
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 6000);
  }

  return (
    <>
      <div className="share__head">
        <span className="share__dot" style={{ background: swatch(config.tint ?? config.colors[0]) }} aria-hidden="true">
          <svg viewBox="0 0 26 20" width="26" height="20">
            <path d={config.icon} fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div>
          <h2 className="sheet__title">Enviar este ZIGUI</h2>
          <p className="small muted">{config.label} · {Math.round(totalSeconds(config.rhythm))} segundos de respiro guiado</p>
        </div>
      </div>

      <div className="share__grid">
        {CHANNELS.slice(0, 1).map((ch) => (
          <a key={ch.id} className="share__btn" href={ch.href(content)} target="_blank" rel="noopener noreferrer" onClick={() => tap(10)}>
            <Icon id={ch.id} />
            {ch.label}
          </a>
        ))}
        <button className="share__btn" onClick={() => void copy("teams")}>
          <Icon id="teams" />
          {notice?.from === "teams" ? "Copiado!" : "Teams"}
        </button>
        {CHANNELS.slice(1).map((ch) => (
          <a
            key={ch.id}
            className="share__btn"
            href={ch.href(content)}
            target={ch.id === "email" ? undefined : "_blank"}
            rel="noopener noreferrer"
            onClick={() => tap(10)}
          >
            <Icon id={ch.id} />
            {ch.label}
          </a>
        ))}
        <button className="share__btn" onClick={() => void copy("copy")}>
          <Icon id="copy" />
          {notice?.from === "copy" ? "Copiado!" : "Copiar"}
        </button>
        {canNativeShare() && (
          <button className="share__btn" onClick={() => { tap(10); void nativeShare(content); }}>
            <Icon id="more" />
            Mais apps
          </button>
        )}
      </div>

      <p className="small muted share__hint" aria-live="polite">
        {notice?.text ?? "Quem receber abre direto este Pulso, sem precisar instalar nem fazer login."}
      </p>
    </>
  );
}
