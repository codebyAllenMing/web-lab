import { createRoot } from "react-dom/client";
import "./index.css";
import App from "@/App.tsx";

// No StrictMode: its double-invoked effects would build the render loop twice in dev.
createRoot(document.getElementById("root")!).render(<App />);
