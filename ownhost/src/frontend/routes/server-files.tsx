import { createRoute } from "@tanstack/react-router";
import { rootRoute } from "..";



export const serverFilesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/servers/$serverName/files",
  component: ServerFiles,
});


function ServerFiles() {
  const { serverName } = serverFilesRoute.useParams();

  return (
    <div>
      <p>Files page for {serverName}</p>
    </div>
  )
}
