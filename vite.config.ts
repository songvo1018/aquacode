import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    // Старая цель сборки: на ТВ-приставках часто стоит давний WebView
    target: "chrome70",
    rollupOptions: { input: ["index.html", "wallpaper.html", "editor.html", "gallery.html"] },
  },
});
