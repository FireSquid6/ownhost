import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle/test",
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgresql://test:test@localhost:5433/proxyctrl_test",
  },
});
