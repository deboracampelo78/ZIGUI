import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import Mascot from "../brand/Mascot";
import CheckinDone from "../components/CheckinDone";
import { useSheet } from "../components/Sheets";
import FocusShell, { TimeBar } from "../components/FocusShell";
import { tap } from "../components/ui";
import { formatClock, useTimer } from "../hooks/useTimer";
import { useZiguiSession } from "../hooks/useZiguiSession";
import PulseCanvas from "../pulse/PulseCanvas";
import { breathLevel, cycleLength, phaseAt, totalSeconds } from "../pulse/rhythms";
import { useSoundscape } from "../pulse/sound/useSoundscape";
import { VISUALS } from "../pulse/visuals";
import { GIFT_PARAM } from "../share";
import { DEFAULT_PULSE_STATE, parseState, pathFor, stateConfig, type StateConfig } from "../zigui";

export default function Pulse() {
  const [params, setParams] = useSearchParams();
  const config = stateConfig(parseState(params.get("estado")));
  const [round, setRound] = useState(0); // "Fazer outro" reinicia tudo
  // Chegou por um link enviado por alguém: começa direto, com um aviso rápido por cima.
  const [gift] = useState(() => params.has(GIFT_PARAM));
  useEffect(() => {
    if (params.has(GIFT_PARAM)) {
      const clean = new URLSearchParams(params);
      clean.delete(GIFT_PARAM);
      setParams(clean, { replace: true }); // recarregar a página não mostra o aviso de novo
    }
  }, [params, setParams]);
  // Sem situação (ou uma que não existe mais): vai para "Respirar".
  if (!config) {
    return <Navigate to={pathFor(DEFAULT_PULSE_STATE)} replace />;
  }
  return (
    <PulseRun
      key={`${config.id}-${round}`}
      config={config}
      gift={gift && round === 0}
      again={() => setRound((r) => r + 1)}
    />
  );
}

/** Aviso que aparece por alguns segundos para quem recebeu o ZIGUI e some sozinho. */
function GiftToast() {
  return (
    <div className="gift-toast" role="status">
      <Mascot mood="happy" size={44} title="Zigui comemorando" />
      <span>Alguém te enviou um ZIGUI 🧘<br /><small>Acompanhe a luz e respire junto.</small></span>
    </div>
  );
}

/** Quanto tempo a frase de despedida fica na tela antes do check-in. */
const CLOSING_MS = 5000;

const sceneKey = (state: string) => `zigui:v1:scene:${state}`;

/** Última cena escolhida para esta situação (lembrada neste aparelho). */
function savedScene(state: string, scenes: string[]): string {
  try {
    const v = window.localStorage.getItem(sceneKey(state));
    if (v && scenes.includes(v)) return v;
  } catch {
    /* sem localStorage */
  }
  return scenes[0];
}

function saveScene(state: string, id: string) {
  try {
    window.localStorage.setItem(sceneKey(state), id);
  } catch {
    /* ignore */
  }
}

function PulseRun({ config, again, gift = false }: { config: StateConfig; again: () => void; gift?: boolean }) {
  const navigate = useNavigate();
  const openSheet = useSheet();
  const { rhythm } = config;
  const scenes = (config.scenes ?? [config.visual]).filter((id) => VISUALS[id]);
  const [scene, setScene] = useState(() => savedScene(config.id, scenes));
  const visual = VISUALS[scene] ?? VISUALS[config.visual];
  const total = totalSeconds(rhythm);
  const breathAt = useMemo(() => (s: number) => breathLevel(rhythm, s), [rhythm]);

  // run → closing (frase de despedida sobre a cena, alguns segundos) → checkin
  const [stage, setStage] = useState<"run" | "closing" | "checkin">("run");
  const zigui = useZiguiSession("pulse", config.id, total);
  const timer = useTimer(total, () => {
    zigui.finish(total, true);
    tap([30, 60, 30]);
    setStage("closing");
  });

  // A frase de despedida fica alguns segundos (ou até um toque) e depois vem o check-in.
  useEffect(() => {
    if (stage !== "closing") return;
    const id = window.setTimeout(() => setStage("checkin"), CLOSING_MS);
    return () => window.clearTimeout(id);
  }, [stage]);

  const t = timer.elapsed;
  const { index: phaseIndex, phase } = phaseAt(rhythm, t);

  // Vibração leve a cada mudança de fase (inspirar, segurar, soltar).
  const lastPhase = useRef(phaseIndex);
  useEffect(() => {
    if (timer.running && lastPhase.current !== phaseIndex) tap(phase.to > 0.5 ? 14 : [8, 40, 8]);
    lastPhase.current = phaseIndex;
  }, [phaseIndex, phase.to, timer.running]);

  // Som ambiente desta situação: começa sozinho e acompanha a respiração.
  const sound = useSoundscape({
    stateId: config.id, t, total, breathAt, phaseIndex, phaseTo: phase.to,
    running: timer.running || stage === "closing", ended: stage === "checkin",
  });

  /** Abre "Enviar". Durante o Pulso, pausa enquanto a janela está aberta e retoma ao fechar. */
  function share() {
    tap(8);
    const wasRunning = stage === "run" && timer.running;
    if (wasRunning) timer.pause();
    openSheet({ kind: "share", config, onClose: wasRunning ? timer.resume : undefined });
  }

  function end() {
    const done = timer.stop();
    if (zigui.finish(done, false)) setStage("checkin");
    else navigate("/");
  }

  if (stage === "checkin") {
    return (
      <FocusShell title={config.label}>
        <CheckinDone onCheckin={(checkin) => zigui.update({ checkin })} again={again} note={config.note} onShare={share} gift={gift} />
      </FocusShell>
    );
  }

  const breathNo = Math.min(rhythm.cycles, Math.floor(t / cycleLength(rhythm)) + 1);

  return (
    <FocusShell
      title={config.label}
      onExit={end}
      onShare={share}
      sound={sound}
      immersive
      background={
        <PulseCanvas
          visual={visual}
          t={t}
          total={total}
          breathAt={breathAt}
          colors={config.colors}
          running={timer.running || stage === "closing"}
          label={`${visual.name}: visual guiando a respiração`}
        />
      }
    >
      {stage === "closing" &&
        createPortal(
          <button className="pulse__closing" onClick={() => setStage("checkin")} aria-live="polite">
            <span>{config.closing}</span>
          </button>,
          document.body,
        )}
      <TimeBar elapsed={t} total={total} />
      {gift && <GiftToast />}
      <div className="pulse__meta">
        <span>{visual.name} · {rhythm.technique}</span>
        <span>
          {breathNo}/{rhythm.cycles} ·{" "}
          <span aria-label={`Faltam ${Math.ceil(timer.remaining)} segundos`}>{formatClock(timer.remaining)}</span>
        </span>
      </div>

      <div className="pulse__space" />
      {sound.blocked && (
        <button className="sound-pill" onClick={sound.unlock}>🔊 Toque para ouvir</button>
      )}

      <p className={`pulse__cue ${phase.to > 0.5 ? "is-in" : "is-out"}`} aria-live="polite">
        {stage === "closing" ? "" : timer.running ? phase.cue : "Pausado"}
      </p>

      {scenes.length > 1 && (
        <div className="scenes" role="radiogroup" aria-label="Escolha a cena">
          {scenes.map((id) => (
            <button
              key={id}
              role="radio"
              aria-checked={id === scene}
              className={`scene-chip${id === scene ? " is-on" : ""}`}
              onClick={() => {
                tap(8);
                setScene(id);
                saveScene(config.id, id);
              }}
            >
              {VISUALS[id].name}
            </button>
          ))}
        </div>
      )}

      <div className="controls">
        {timer.running ? (
          <button className="btn btn--glass" onClick={timer.pause}>Pausar</button>
        ) : (
          <button className="btn" onClick={timer.resume}>Continuar</button>
        )}
        <button className="btn btn--glass" onClick={end}>Encerrar</button>
      </div>
    </FocusShell>
  );
}
