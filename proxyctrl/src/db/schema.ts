import { pgTable, integer, text, timestamp } from "drizzle-orm/pg-core";

export const usersTable = pgTable("user", {
  id: text().notNull().primaryKey(),
  allocatedPorts: integer(),
  email: text().notNull(),
  hashedPassword: text().notNull(),
});


export const sessionsTable = pgTable("session", {
  id: text().notNull().primaryKey(),
  userId: text().references(() => usersTable.id).notNull(),
  // gets one month from now
  expiresAt: timestamp().notNull().$defaultFn(() => new Date(new Date().setMonth(new Date().getMonth() + 1))),
});


export const proxiesTable = pgTable("proxy", {
  address: text().notNull().primaryKey(),
  portRange: text().notNull(),
});

export const ownedPorts = pgTable("port", {
  id: text().notNull().primaryKey(),
  port: integer(),
  userId: text().references(() => usersTable.id).notNull(),
});


