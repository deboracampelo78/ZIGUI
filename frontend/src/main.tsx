import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import App from "./App";
import { SheetProvider } from "./components/Sheets";
import { UserSessionProvider } from "./session/userSession";
import "@fontsource-variable/nunito";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <UserSessionProvider>
        <SheetProvider>
          <App />
        </SheetProvider>
      </UserSessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
