import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // Старая цель сборки: на ТВ-приставках часто стоит давний WebView
    target: "chrome70",
    rollupOptions: { input: ["index.html", "wallpaper.html", "editor.html", "gallery.html"] },
  },
});
