import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "..";



export const serverConsoleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/servers/$serverName",
  component: ServerConsole,
});


function ServerConsole() {
  const { serverName } = serverConsoleRoute.useParams();

  return (
    <div>
      <p>Console page for {serverName}</p>
    </div>
  )
}
