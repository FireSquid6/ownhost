import { sqliteTable, text, int } from "drizzle-orm/sqlite-core";


export const usersTable = sqliteTable("user", {
  id: text("id").notNull().primaryKey(),
  email: text("email").notNull(),
  hashedPassword: text("hashed_password").notNull(),
})


// each server created by a user gets its own id
export const serversTable = sqliteTable("server", {
  id: text("id").notNull().primaryKey(),
  owner: text("owner").references(() => usersTable.id),
})

export const frpServersTable = sqliteTable("frp_servers", {
  id: text("id").notNull().primaryKey(),
  ipAddress: text("ip_address").notNull(),
  region: text("region").notNull(),
  // this is a string in the form:
  // number-number, number-number ...
  //
  // That enumerates the ports useable by the 
  usablePorts: text("useable_ports").notNull(),
})


export const claimedPortsTable = sqliteTable("ports", {
})
