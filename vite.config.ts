import { defineConfig } from "vite";
// @ts-expect-error The package "vite-plugin-raw" does not include type declarations
import raw from "vite-plugin-raw";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

// https://vite.dev/config/
export default defineConfig({
    plugins: [
        react(),
        raw({
            match: /\.frag$/,
        })
    ],
    server: {
        headers: {
            "Cache-Control": "public, max-age=60"
        },
        cors: true
    },
    build: {
        rollupOptions: {
            input: {
                main: resolve(__dirname, "index.html"),
                background: resolve(__dirname, "background.html"),
            },
            output: {
                manualChunks(id) {
                    if (id.includes("effect_record.json")) return "data-effects";
                    if (id.includes("spells_record.json")) return "data-spells";
                    if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/") || id.includes("node_modules/react-router")) {
                        return "vendor-react";
                    }
                    if (id.includes("node_modules/@owlbear-rodeo/sdk")) {
                        return "vendor-obr";
                    }
                    if (id.includes("node_modules/lz-string") || id.includes("node_modules/immer")) {
                        return "vendor-core";
                    }
                }
            }
        }
    }
});
