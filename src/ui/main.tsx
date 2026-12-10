import "@fontsource/archivo-black/400.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { migrate } from "./migrate";
import "./style.css";

// Upgrade saved data from older versions of the app before anything reads it.
migrate();

// The box art is drawn on canvases, which do not wait for fonts: load the box font first.
const boxFont = ['400 100px "Archivo Black"'].map((f) =>
  document.fonts.load(f),
);
Promise.all(boxFont)
  .catch(() => {})
  .then(() =>
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
