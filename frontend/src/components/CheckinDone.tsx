import { useState } from "react";
import { useNavigate } from "react-router-dom";

import type { ZiguiCheckin } from "../api";
import Mascot from "../brand/Mascot";
import { CHECKINS } from "../zigui";
import { tap } from "./ui";
import { useDownloadApp } from "./useDownloadApp";

/** Check-in final ("Mais leve", "Igual", "Pronto para seguir") e a mensagem de encerramento. */
export default function CheckinDone({ onCheckin, again, note, onShare, gift = false }: {
  onCheckin: (c: ZiguiCheckin) => void;
  again: () => void;
  /** Recado gentil da situação (cuidados / onde buscar ajuda). */
  note?: string;
  /** "Enviar este ZIGUI para alguém". */
  onShare?: () => void;
  /** A pessoa chegou por um ZIGUI que alguém enviou. */
  gift?: boolean;
}) {
  const navigate = useNavigate();
  const [choice, setChoice] = useState<ZiguiCheckin | null>(null);
  const reply = CHECKINS.find((c) => c.id === choice)?.reply;
  const app = useDownloadApp();

  if (!choice) {
    return (
      <section className="checkin">
        <Mascot mood="breathe" size={112} className="checkin__mascot" title="Zigui respirando" />
        <h1 className="checkin__title">E agora, como está?</h1>
        <div className="checkin__options">
          {CHECKINS.map((c) => (
            <button
              key={c.id}
              className={`chip chip--${c.id}`}
              onClick={() => {
                tap();
                setChoice(c.id);
                onCheckin(c.id);
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
        <button className="link-btn" onClick={() => navigate("/")}>Pular</button>
      </section>
    );
  }
  return (
    <section className="checkin">
      <Mascot
        mood={choice === "same" ? "calm" : "happy"}
        size={128}
        className="checkin__mascot"
        title={choice === "same" ? "Zigui tranquilo" : "Zigui comemorando"}
      />
      <p className="checkin__reply">{reply}</p>
      {note && <p className="checkin__note">{note}</p>}
      <button className="btn btn--block" onClick={() => navigate("/")}>{gift ? "Conhecer outros ZIGUIs" : "Voltar ao início"}</button>
      {onShare && (
        <button className="btn btn--ghost btn--block" onClick={onShare}>🧘 Enviar este ZIGUI para alguém</button>
      )}
      {choice === "same" && <button className="btn btn--ghost btn--block" onClick={again}>Fazer outro ZIGUI</button>}
      {app.visible && (
        <div className={`get-app${gift ? " get-app--gift" : ""}`}>
          <p className="get-app__title">
            {gift ? "Alguém te enviou este ZIGUI 🧘 Tenha o seu no celular" : "Gostou? Tenha o ZIGUI no seu celular 🧘"}
          </p>
          <p className="get-app__text">Um respiro a um toque, a qualquer hora. Grátis e funciona sem internet.</p>
          <button className="download-btn download-btn--block" onClick={() => void app.download()}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <rect x="6" y="2.5" width="12" height="19" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7v7m-3-3 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Baixar no celular
          </button>
        </div>
      )}
    </section>
  );
}
