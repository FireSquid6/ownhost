import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle/dev",
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgresql://dev:dev@localhost:5432/proxyctrl_dev",
  },
});
