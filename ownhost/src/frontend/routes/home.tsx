import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "..";



export const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => {
    return (
      <div>
        <p>Home page</p>
      </div>
    )
  }
});
