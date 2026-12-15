import { defineConfig } from "vite";
import { moduleReport } from "./shared/module-report";

export default defineConfig({
  build: { target: "es2022", minify: false },
  plugins: [moduleReport()],
});
