import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Shared mkcert certificate lives at <repo>/infra/certs (three levels up from frontend/).
const cert = (name: string) => readFileSync(fileURLToPath(new URL(`../../../infra/certs/${name}`, import.meta.url)));

// https://vite.dev/config/
export default defineConfig({
	plugins: [react()],
	server: {
		port: 30002,
		strictPort: true,
		https: {
			cert: cert("localhost.pem"),
			key: cert("localhost-key.pem"),
		},
		// No backend in this experiment, so there is no /api proxy.
	},
});
