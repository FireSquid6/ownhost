
// this allows us to wait for servers to close

let cleanupMethods: CleanupMethod[] = [];
export type CleanupMethod = () => Promise<void>;

export function addCleanup(m: CleanupMethod) {
  cleanupMethods.push(m);
}

export function removeCleanup(m: CleanupMethod) {
  cleanupMethods = cleanupMethods.filter((c) => c !== m);
}


process.on("SIGINT", async () => {
  console.log("Cleaning up...")
  await Promise.all(cleanupMethods.map(c => c()));
  console.log("Done!");
  process.exit(0);
});
