import { defineConfig } from "vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";

// Find this computer's local network IP, so the QR code shown on
// https://localhost points the phone at an address it can actually reach.
function lanIp(): string {
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "";
}

export default defineConfig({
  base: "./",
  plugins: [basicSsl()],
  define: {
    __LAN_IP__: JSON.stringify(lanIp()),
  },
  server: {
    host: true, // listen on the LAN, not only on localhost
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    rollupOptions: {
      input: {
        hub: resolve(import.meta.dirname, "index.html"),
        tennis: resolve(import.meta.dirname, "tennis/index.html"),
        sword: resolve(import.meta.dirname, "sword/index.html"),
        shooter: resolve(import.meta.dirname, "shooter/index.html"),
        controller: resolve(import.meta.dirname, "controller/index.html"),
      },
    },
  },
});
