import { Navigate, Route, Routes } from "react-router-dom";

import Now from "./pages/Now";
import Pulse from "./pages/Pulse";

// Nada exige login: o app funciona anônimo desde o primeiro toque.
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Now />} />
      <Route path="/pulso" element={<Pulse />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
