import { jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export interface SavedGridColumnEntry {
  colId: string;
  hide?: boolean;
  width?: number | null;
  flex?: number | null;
  pinned?: "left" | "right" | null;
}

export interface SavedGridColumnState {
  version: 1;
  columns: SavedGridColumnEntry[];
}

export const userGridPreferencesTable = pgTable(
  "user_grid_preferences",
  {
    staffId: text("staff_id").notNull(),
    gridId: text("grid_id").notNull(),
    columnState: jsonb("column_state").$type<SavedGridColumnState>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.staffId, table.gridId], name: "user_grid_preferences_pkey" }),
  ],
);

export type UserGridPreference = typeof userGridPreferencesTable.$inferSelect;
export type InsertUserGridPreference = typeof userGridPreferencesTable.$inferInsert;
