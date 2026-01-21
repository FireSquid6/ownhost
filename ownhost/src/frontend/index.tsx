import "./main.css";
import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ServerConsole } from "./routes/server-console";
import { Home } from "./routes/home";
import { ServerNetworking } from "./routes/server-networking";
import { ServerFiles } from "./routes/server-files";
import { ServerWorlds } from "./routes/server-worlds";
import { ServerConfig } from "./routes/server-config";
import { Authentication } from "./routes/authentication";
import { MainLayout } from "./layouts/main";
import { ServerLayout } from "./layouts/server";
import { queryClient } from "./lib/query-client";

const rootElement = document.getElementById("root")!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<MainLayout />}>
              <Route index element={<Home />} />
              <Route path="authentication" element={<Authentication />} />
              <Route path="servers" element={<ServerLayout />}>
                <Route path=":serverName" element={<ServerConsole />} />
                <Route path=":serverName/worlds" element={<ServerWorlds />} />
                <Route path=":serverName/files" element={<ServerFiles />} />
                <Route path=":serverName/config" element={<ServerConfig />} />
                <Route path=":serverName/networking" element={<ServerNetworking />} />
              </Route>
            </Route>
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}
