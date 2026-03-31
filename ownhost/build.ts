import fs from "fs";
import path from "path";
import tailwind from "bun-plugin-tailwind";


const outdir = path.join(__dirname, "out");

if (!fs.existsSync(outdir)) {
  fs.mkdirSync(outdir);
}


await Bun.build({
  entrypoints: ["./src/main.ts"],
  compile: {
    outfile: "./out/ownhost"
  },
  sourcemap: "inline",
  plugins: [
    tailwind,
  ]
});
