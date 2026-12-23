import { sql } from "drizzle-orm";
import {
  boolean, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

export const dutySwapStatus = pgEnum("duty_swap_status", ["pending", "accepted", "declined", "expired"]);
export const appNotificationType = pgEnum("app_notification_type", ["swap_request", "swap_response", "task_reminder", "cycle_reset", "task_completed"]);

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("email_verified", { mode: "date" }),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Auth.js Drizzle adapter tables.
export const accounts = pgTable("accounts", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(), provider: text("provider").notNull(), providerAccountId: text("provider_account_id").notNull(),
  refresh_token: text("refresh_token"), access_token: text("access_token"), expires_at: integer("expires_at"),
  token_type: text("token_type"), scope: text("scope"), id_token: text("id_token"), session_state: text("session_state"),
}, (table) => [primaryKey({ columns: [table.provider, table.providerAccountId] })]);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable("verification_tokens", {
  identifier: text("identifier").notNull(), token: text("token").notNull(), expires: timestamp("expires", { mode: "date" }).notNull(),
}, (table) => [primaryKey({ columns: [table.identifier, table.token] })]);

export const groups = pgTable("groups", {
  id: uuid("id").defaultRandom().primaryKey(), name: text("name").notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  cycleNumber: integer("cycle_number").notNull().default(1),
  cycleInterval: text("cycle_interval", { enum: ["manual", "daily", "weekly", "monthly"] }).notNull().default("manual"),
  nextCycleAt: timestamp("next_cycle_at", { withTimezone: true }),
});

export const groupMembers = pgTable("group_members", {
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["admin", "member"] }).notNull().default("member"),
  joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [primaryKey({ columns: [table.groupId, table.userId] }), index("group_members_user_id_idx").on(table.userId)]);

export const dutyTasks = pgTable("duty_tasks", {
  id: uuid("id").defaultRandom().primaryKey(), groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  title: text("title").notNull(), scheduleLabel: text("schedule_label"),
  dueAt: timestamp("due_at", { withTimezone: true }),
  proofUrl: text("proof_url"),
  proofNote: text("proof_note"),
  isCompleted: boolean("is_completed").notNull().default(false),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  completedBy: text("completed_by").references(() => users.id, { onDelete: "set null" }),
  orderIndex: integer("order_index").notNull().default(0),
}, (table) => [index("duty_tasks_group_order_idx").on(table.groupId, table.orderIndex)]);

export const dutyAssignments = pgTable("duty_assignments", {
  taskId: uuid("task_id").notNull().references(() => dutyTasks.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.taskId, table.userId] })]);

export const dutyTaskCompletions = pgTable("duty_task_completions", {
  taskId: uuid("task_id").notNull().references(() => dutyTasks.id, { onDelete: "cascade" }),
  cycleNumber: integer("cycle_number").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  points: integer("points").notNull().default(1),
  completedAt: timestamp("completed_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.taskId, table.cycleNumber] }),
  index("duty_task_completions_user_idx").on(table.userId),
]);

export const dutySwapRequests = pgTable("duty_swap_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull().references(() => dutyTasks.id, { onDelete: "cascade" }),
  cycleNumber: integer("cycle_number").notNull(),
  requesterId: text("requester_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  targetId: text("target_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason"),
  status: dutySwapStatus("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true })
    .default(sql`now() + interval '24 hours'`)
    .notNull(),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
}, (table) => [
  index("duty_swap_requests_group_cycle_idx").on(table.groupId, table.cycleNumber),
  uniqueIndex("duty_swap_pending_task_cycle_idx")
    .on(table.taskId, table.cycleNumber)
    .where(sql`${table.status} = 'pending'`),
  uniqueIndex("duty_swap_accepted_task_cycle_idx")
    .on(table.taskId, table.cycleNumber)
    .where(sql`${table.status} = 'accepted'`),
]);

export const appNotifications = pgTable("app_notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  groupId: uuid("group_id").references(() => groups.id, { onDelete: "cascade" }),
  type: appNotificationType("type").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  link: text("link"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("app_notifications_user_created_idx").on(table.userId, table.createdAt),
]);
