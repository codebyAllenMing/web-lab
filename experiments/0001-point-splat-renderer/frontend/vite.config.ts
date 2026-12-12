import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Shared mkcert certificate: <repo>/infra/certs/, three levels up from frontend/.
const certDir = fileURLToPath(new URL("../../../infra/certs/", import.meta.url));

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
	plugins: [react()],
	// "@/..." = src/... ; tsconfig.app.json declares the same mapping in `paths` for the type checker.
	resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
	// The certificate is only read for the dev server, so `pnpm build` works without it.
	// No backend in this experiment, so there is no `/api` proxy.
	server:
		command === "serve"
			? {
					port: 30001,
					strictPort: true,
					https: {
						cert: readFileSync(`${certDir}localhost.pem`),
						key: readFileSync(`${certDir}localhost-key.pem`),
					},
				}
			: undefined,
}));
