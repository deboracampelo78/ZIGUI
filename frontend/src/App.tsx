import { Navigate, Route, Routes, useParams } from "react-router-dom";

import Now from "./pages/Now";
import Pulse from "./pages/Pulse";
import { GIFT_PARAM } from "./share";

/** Link curto de um ZIGUI enviado: /z/eyes -> boas-vindas do Pulso "Descansar a vista". */
function GiftLink() {
  const { estado = "" } = useParams();
  return <Navigate to={`/pulso?estado=${encodeURIComponent(estado)}&${GIFT_PARAM}=1`} replace />;
}

// Nada exige login: o app funciona anônimo desde o primeiro toque.
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Now />} />
      <Route path="/pulso" element={<Pulse />} />
      <Route path="/z/:estado" element={<GiftLink />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
