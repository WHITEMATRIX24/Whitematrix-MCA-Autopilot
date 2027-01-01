import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { PortalTest } from "./PortalTest.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {import.meta.env.MODE === "portal-test" ? <PortalTest /> : <App />}
  </StrictMode>,
);
