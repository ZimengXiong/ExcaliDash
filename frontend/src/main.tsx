import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { directDrawingId, preloadEditor } from "./editorRoute";
import { configureDisplayFont } from "./utils/displayFont";
import { prefetchDrawing } from "./utils/drawingPrefetch";

configureDisplayFont();

const openedDrawingId = directDrawingId(window.location.pathname);
if (openedDrawingId) {
  prefetchDrawing(openedDrawingId, true);
  void preloadEditor().catch(() => undefined);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
