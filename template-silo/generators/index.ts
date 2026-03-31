import fs from "fs";
import type { RemoteTemplate } from "../covenant";
import { fetchFabricTemplates } from "./fabric";



const VERSIONS_JSON_FILE = "./templates.json";

export async function refreshTemplates() {
  const allVersions: RemoteTemplate[] = [];

  console.log("Fetching fabric templates...");
  const fabric = await fetchFabricTemplates();
  allVersions.push(...fabric);


  fs.writeFileSync(VERSIONS_JSON_FILE, JSON.stringify(allVersions));

}
