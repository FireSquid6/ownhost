import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "..";
import { ServerLayout } from "../layouts/server";



export const serverRootRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/servers",
  component: ServerLayout,
});

