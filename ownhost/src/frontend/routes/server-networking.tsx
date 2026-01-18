import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "..";



export const serverNetworkingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/servers/$serverName/networking",
  component: ServerNetworking,
});


function ServerNetworking() {
  const { serverName } = serverNetworkingRoute.useParams();

  return (
    <div>
      <p>Networking page for {serverName}</p>
    </div>
  )
}
