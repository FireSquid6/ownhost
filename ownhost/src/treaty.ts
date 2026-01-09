import type { App } from "./api";
import { treaty } from "@elysiajs/eden";


export function getTreaty(url: string) {
  return treaty<App>(url);
}
