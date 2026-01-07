import { pgTable, integer, text, timestamp, boolean } from "drizzle-orm/pg-core";
import type { InferSelectModel } from "drizzle-orm";
import { dateOneHourFromNow, dateOneMonthFromNow } from "./dates";

export const usersTable = pgTable("users", {
  id: text().notNull().primaryKey(),
  allocatedPorts: integer(),
  email: text().notNull(),
  hashedPassword: text().notNull(),
  verified: boolean(),
});

export type User = InferSelectModel<typeof usersTable>;


export const sessionsTable = pgTable("sessions", {
  token: text().notNull().primaryKey(),
  userId: text().references(() => usersTable.id).notNull(),
  // gets one month from now
  expiresAt: timestamp().notNull().$defaultFn(dateOneMonthFromNow),
});
export type Session = InferSelectModel<typeof sessionsTable>;

export const resetTable = pgTable("resets", {
  id: text().notNull().unique().primaryKey(),
  userId: text().notNull().references(() => usersTable.id),
  expiresAt: timestamp().notNull().$defaultFn(dateOneHourFromNow),
  key: text().notNull(),
});
export type ResetToken = InferSelectModel<typeof resetTable>;



export const proxiesTable = pgTable("proxies", {
  address: text().notNull().primaryKey(),
  region: text().notNull(),
  // allowed port range in: portStart-portEnd
  // you cannot allocate ports outside of that range
  portStart: integer().notNull(),
  portEnd: integer().notNull(),
});

export type StoredProxy = InferSelectModel<typeof proxiesTable>;

export const ownedPorts = pgTable("ports", {
  id: text().notNull().primaryKey(),
  proxyAddress: text().notNull().references(() => proxiesTable.address),
  port: integer().notNull(),
  userId: text().references(() => usersTable.id).notNull(),
});

export type OwnedPort = InferSelectModel<typeof ownedPorts>;


