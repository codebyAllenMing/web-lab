import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";

// No StrictMode on purpose: the double-invoked effects would create and tear down
// the audio engine twice in dev, which only adds noise to a timing experiment.
createRoot(document.getElementById("root")!).render(<App />);
