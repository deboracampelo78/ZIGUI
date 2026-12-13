import { useEffect, useMemo, useRef, useState } from "react";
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
import { VISUALS } from "../pulse/visuals";
import { GIFT_PARAM } from "../share";
import { DEFAULT_PULSE_STATE, parseState, pathFor, stateConfig, swatch, type StateConfig } from "../zigui";

const colorKey = (state: string) => `zigui:v1:color:${state}`;

/** Cor escolhida para este Pulso (lembrada neste aparelho). */
function savedHue(config: StateConfig): number {
  try {
    const v = Number(window.localStorage.getItem(colorKey(config.id)));
    if (config.colors.includes(v)) return v;
  } catch {
    /* sem localStorage */
  }
  return config.colors[0];
}

export default function Pulse() {
  const [params, setParams] = useSearchParams();
  const config = stateConfig(parseState(params.get("estado")));
  const [round, setRound] = useState(0); // "Fazer outro" reinicia tudo
  // Sem situação (ou uma que não existe mais): vai para "Preciso respirar".
  if (!config) {
    return <Navigate to={pathFor(DEFAULT_PULSE_STATE)} replace />;
  }
  // Chegou por um link enviado por alguém: boas-vindas antes de começar.
  if (params.get(GIFT_PARAM)) {
    return <GiftIntro config={config} start={() => setParams({ estado: config.id }, { replace: true })} />;
  }
  return <PulseRun key={`${config.id}-${round}`} config={config} again={() => setRound((r) => r + 1)} />;
}

function GiftIntro({ config, start }: { config: StateConfig; start: () => void }) {
  const navigate = useNavigate();
  return (
    <FocusShell title="ZIGUI">
      <section className="gift">
        <Mascot mood="happy" size={128} className="gift__mascot" title="Zigui comemorando" />
        <p className="gift__kicker">Alguém te enviou um ZIGUI 💜</p>
        <h1 className="gift__title">{config.label}</h1>
        <p className="muted">
          {Math.round(totalSeconds(config.rhythm))} segundos de respiro guiado. Só acompanhe a luz e respire junto.
        </p>
        <button className="btn btn--block" onClick={() => { tap(12); start(); }}>Começar</button>
        <button className="link-btn" onClick={() => navigate("/")}>Conhecer o ZIGUI</button>
      </section>
    </FocusShell>
  );
}

function PulseRun({ config, again }: { config: StateConfig; again: () => void }) {
  const navigate = useNavigate();
  const openSheet = useSheet();
  const { rhythm } = config;
  const visual = VISUALS[config.visual];
  const total = totalSeconds(rhythm);
  const breathAt = useMemo(() => (s: number) => breathLevel(rhythm, s), [rhythm]);
  const [hue, setHue] = useState(() => savedHue(config));

  const [stage, setStage] = useState<"run" | "checkin">("run");
  const zigui = useZiguiSession("pulse", config.id, total);
  const timer = useTimer(total, () => {
    zigui.finish(total, true);
    tap([30, 60, 30]);
    setStage("checkin");
  });

  const t = timer.elapsed;
  const { index: phaseIndex, phase } = phaseAt(rhythm, t);

  // Vibração leve a cada mudança de fase (inspirar, segurar, soltar).
  const lastPhase = useRef(phaseIndex);
  useEffect(() => {
    if (timer.running && lastPhase.current !== phaseIndex) tap(phase.to > 0.5 ? 14 : [8, 40, 8]);
    lastPhase.current = phaseIndex;
  }, [phaseIndex, phase.to, timer.running]);

  function chooseColor(value: number) {
    tap(8);
    setHue(value);
    try {
      window.localStorage.setItem(colorKey(config.id), String(value));
    } catch {
      /* ignore */
    }
  }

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
        <CheckinDone onCheckin={(checkin) => zigui.update({ checkin })} again={again} note={config.note} onShare={share} />
      </FocusShell>
    );
  }

  const breathNo = Math.min(rhythm.cycles, Math.floor(t / cycleLength(rhythm)) + 1);

  return (
    <FocusShell
      title={config.label}
      onExit={end}
      onShare={share}
      immersive
      background={
        <PulseCanvas
          visual={visual}
          t={t}
          total={total}
          breathAt={breathAt}
          hue={hue}
          running={timer.running}
          label={`${visual.name}: visual guiando a respiração`}
        />
      }
    >
      <TimeBar elapsed={t} total={total} />
      <div className="pulse__meta">
        <span>{visual.name} · {rhythm.technique}</span>
        <span>
          {breathNo}/{rhythm.cycles} ·{" "}
          <span aria-label={`Faltam ${Math.ceil(timer.remaining)} segundos`}>{formatClock(timer.remaining)}</span>
        </span>
      </div>

      <div className="pulse__space" />

      <p className={`pulse__cue ${phase.to > 0.5 ? "is-in" : "is-out"}`} aria-live="polite">
        {timer.running ? phase.cue : "Pausado"}
      </p>

      {config.colors.length > 1 && (
        <div className="swatches" role="radiogroup" aria-label="Cor do Pulso">
          {config.colors.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={c === hue}
              aria-label={`Cor ${config.colors.indexOf(c) + 1}`}
              className={`swatch${c === hue ? " is-on" : ""}`}
              style={{ background: swatch(c) }}
              onClick={() => chooseColor(c)}
            />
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
