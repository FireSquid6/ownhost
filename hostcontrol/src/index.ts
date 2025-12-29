import { serve } from "bun";
import { apiRoutes } from "./api";
import index from "./frontend/index.html";


const server = serve({
  routes: {
    // Serve index.html for all unmatched routes.
    "/*": index,
    "/api/*": {
      GET: (req) => apiRoutes.handle(req),
      PATCH: (req) => apiRoutes.handle(req),
      POST: (req) => apiRoutes.handle(req),
      PUT: (req) => apiRoutes.handle(req),
      DELETE: (req) => apiRoutes.handle(req),
    }
  },

  development: process.env.NODE_ENV !== "production" && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
});

console.log(`🚀 Server running at ${server.url}`);
