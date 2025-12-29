import fs from "fs";
import tailwindPlugin from "bun-plugin-tailwind";
import path from "path";

process.chdir(path.resolve(import.meta.dirname, ".."));
if (fs.existsSync("./dist")) {
  fs.rmSync("./dist", { recursive: true });
}

fs.mkdirSync("./dist");


await Bun.build({
  entrypoints: ["./src/index.ts"],
  outdir: "./dist",
  target: "bun",
  minify: false,
  sourcemap: "inline",
  plugins: [tailwindPlugin],
});

console.log("Bundle complete! Output: dist/index.js");
