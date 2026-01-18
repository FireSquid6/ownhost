import "./main.css";
import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import {
  RouterProvider,
  createRouter,
  createRootRoute,
} from '@tanstack/react-router'
import { serverConsoleRoute } from "./routes/server-console";
import { homeRoute } from "./routes/home";
import { serverNetworkingRoute } from "./routes/server-networking";
import { serverFilesRoute } from "./routes/server-files";
import { MainLayout } from "./layouts/main";

export const rootRoute = createRootRoute({
  component: MainLayout,
})

const routeTree = rootRoute.addChildren([
  serverConsoleRoute,
  serverNetworkingRoute,
  serverFilesRoute,
  homeRoute
])

const router = createRouter({ routeTree })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const rootElement = document.getElementById("root")!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  )
}
