import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Browser-generated ErrorEvents (for example layout observer errors) may not
// contain an Error object, so the development overlay loses their message.
if (import.meta.env.DEV) {
  window.addEventListener("error", (event) => {
    if (!event.error) {
      console.error("[browser-runtime-error]", event.message, {
        source: event.filename,
        line: event.lineno,
        column: event.colno,
      });
    }
  });
}

createRoot(document.getElementById("root")!).render(<App />);
