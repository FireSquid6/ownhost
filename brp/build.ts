import fs from "fs";
import path from "path";


const outdir = path.join(__dirname, "out");

if (!fs.existsSync(outdir)) {
  fs.mkdirSync(outdir);
}


await Bun.build({
  entrypoints: ["./server/main.ts"],
  compile: {
    outfile: "./out/brps"
  },
  sourcemap: "inline",
});

await Bun.build({
  entrypoints: ["./client/main.ts"],
  compile: {
    outfile: "./out/brpc"
  },
  sourcemap: "inline",
});
