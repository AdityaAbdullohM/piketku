"use server";

import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/db";
import { appNotifications, dutyAssignments, dutySwapRequests, dutyTaskCompletions, dutyTasks, groupMembers, groups, users } from "@/db/schema";

const groupInput = z.string().trim().min(2).max(80);
const taskInput = z.object({
  title: z.string().trim().min(2).max(100),
  schedule: z.string().trim().max(40).optional(),
  dueAt: z.string().datetime({ offset: true }).optional().nullable(),
});
const taskSwapInput = z.object({
  groupId: z.string().uuid(),
  taskId: z.string().uuid(),
  targetId: z.string().trim().min(1).max(255),
  reason: z.string().trim().max(160).optional(),
});
const swapResponseInput = z.object({ requestId: z.string().uuid(), accept: z.boolean() });
const cycleHistoryInput = z.object({
  groupId: z.string().uuid(),
  cycleNumber: z.number().int().min(1),
});
type AppDatabase = NonNullable<typeof db>;
const TASK_SWAP_EXPIRATION_MS = 24 * 60 * 60 * 1000;

async function context() {
  const session = await auth();
  const user = session?.user;
  if (!user?.id) throw new Error("Silakan masuk dengan Google terlebih dahulu.");
  if (!db) throw new Error("DATABASE_URL belum diatur. Hubungkan database Neon untuk mulai.");
  return { userId: user.id, db };
}

async function requireMember(groupId: string, userId: string) {
  const { db } = await context();
  const [member] = await db.select().from(groupMembers).where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId))).limit(1);
  if (!member) throw new Error("Anda bukan anggota grup ini.");
  return member;
}

async function effectiveAssignees(database: AppDatabase, taskId: string, cycleNumber: number) {
  const baseAssignments = await database.select({ userId: dutyAssignments.userId })
    .from(dutyAssignments).where(eq(dutyAssignments.taskId, taskId));
  const acceptedSwaps = await database.select({
    requesterId: dutySwapRequests.requesterId,
    targetId: dutySwapRequests.targetId,
  }).from(dutySwapRequests).where(and(
    eq(dutySwapRequests.taskId, taskId),
    eq(dutySwapRequests.cycleNumber, cycleNumber),
    eq(dutySwapRequests.status, "accepted"),
  )).orderBy(asc(dutySwapRequests.createdAt));
  const assigneeIds = new Set(baseAssignments.map((assignment) => assignment.userId));
  for (const swap of acceptedSwaps) {
    if (assigneeIds.delete(swap.requesterId)) assigneeIds.add(swap.targetId);
  }
  return [...assigneeIds];
}

async function createNotification(
  database: AppDatabase,
  userId: string,
  groupId: string,
  type: "swap_request" | "swap_response" | "task_reminder" | "cycle_reset" | "task_completed",
  title: string,
  body: string,
) {
  await database.insert(appNotifications).values({ userId, groupId, type, title, body });
}

export async function getDashboard(selectedGroupId?: string) {
  const { userId, db } = await context();
  const now = new Date();
  await db.update(dutySwapRequests).set({ status: "expired", respondedAt: now })
    .where(and(eq(dutySwapRequests.status, "pending"), lt(dutySwapRequests.expiresAt, now)));
  const memberships = await db.select({
    groupId: groupMembers.groupId,
    role: groupMembers.role,
    name: groups.name,
    inviteCode: groups.inviteCode,
    cycleNumber: groups.cycleNumber,
    cycleInterval: groups.cycleInterval,
    nextCycleAt: groups.nextCycleAt,
  })
    .from(groupMembers).innerJoin(groups, eq(groupMembers.groupId, groups.id)).where(eq(groupMembers.userId, userId));
  const group = memberships.find((item) => item.groupId === selectedGroupId) ?? memberships[0];
  const profile = (await db.select({ id: users.id, name: users.name, email: users.email, image: users.image }).from(users).where(eq(users.id, userId)).limit(1))[0];
  if (!group) return { user: profile, group: null, groups: memberships, members: [], tasks: [] };
  const memberRows = await db.select({ id: users.id, name: users.name, email: users.email, image: users.image })
    .from(groupMembers).innerJoin(users, eq(groupMembers.userId, users.id)).where(eq(groupMembers.groupId, group.groupId));
  const completionRows = await db.select({
    userId: dutyTaskCompletions.userId,
    points: sql<number>`coalesce(sum(${dutyTaskCompletions.points}), 0)::int`,
  }).from(dutyTaskCompletions).innerJoin(dutyTasks, eq(dutyTaskCompletions.taskId, dutyTasks.id))
    .where(eq(dutyTasks.groupId, group.groupId)).groupBy(dutyTaskCompletions.userId);
  const pointsByUser = new Map(completionRows.map((row) => [row.userId, row.points]));
  const members = memberRows.map((member) => ({ ...member, points: pointsByUser.get(member.id) ?? 0 }));
  const tasks = await db.select({
    id: dutyTasks.id, title: dutyTasks.title, schedule: dutyTasks.scheduleLabel,
    dueAt: dutyTasks.dueAt, proofUrl: dutyTasks.proofUrl, proofNote: dutyTasks.proofNote,
    completed: dutyTasks.isCompleted, completedAt: dutyTasks.completedAt,
    completedBy: dutyTasks.completedBy, order: dutyTasks.orderIndex,
  }).from(dutyTasks).where(eq(dutyTasks.groupId, group.groupId)).orderBy(asc(dutyTasks.orderIndex), asc(dutyTasks.title));
  const assignments = tasks.length ? await db.select().from(dutyAssignments).where(inArray(dutyAssignments.taskId, tasks.map((task) => task.id))) : [];
  const swapRequests = tasks.length ? await db.select().from(dutySwapRequests).where(and(
    eq(dutySwapRequests.groupId, group.groupId),
    eq(dutySwapRequests.cycleNumber, group.cycleNumber),
  )).orderBy(asc(dutySwapRequests.createdAt)) : [];
  const notifications = await db.select()
    .from(appNotifications)
    .where(eq(appNotifications.userId, userId))
    .orderBy(desc(appNotifications.createdAt))
    .limit(30);
  return {
    user: profile,
    group: { ...group, id: group.groupId, role: group.role },
    groups: memberships,
    members,
    notifications,
    swapRequests,
    tasks: tasks.map((task) => {
      const taskSwaps = swapRequests.filter((swap) => swap.taskId === task.id);
      const base = assignments.filter((assignment) => assignment.taskId === task.id).map((assignment) => assignment.userId);
      const assigneeIds = new Set(base);
      for (const swap of taskSwaps) {
        if (swap.status === "accepted" && assigneeIds.delete(swap.requesterId)) assigneeIds.add(swap.targetId);
      }
      return { ...task, assignments: [...assigneeIds], swapRequests: taskSwaps };
    }),
  };
}

export async function getCycleHistory(groupId: string, cycleNumber: number) {
  const parsed = cycleHistoryInput.safeParse({ groupId, cycleNumber });
  if (!parsed.success) throw new Error("Siklus riwayat tidak valid.");
  const { db, userId } = await context();
  await requireMember(parsed.data.groupId, userId);

  const [group] = await db.select({ cycleNumber: groups.cycleNumber })
    .from(groups).where(eq(groups.id, parsed.data.groupId)).limit(1);
  if (!group || parsed.data.cycleNumber >= group.cycleNumber) {
    throw new Error("Riwayat hanya tersedia untuk siklus yang sudah berlalu.");
  }

  return db.select({
    taskId: dutyTaskCompletions.taskId,
    taskTitle: dutyTasks.title,
    memberName: users.name,
    points: dutyTaskCompletions.points,
    completedAt: dutyTaskCompletions.completedAt,
  }).from(dutyTaskCompletions)
    .innerJoin(dutyTasks, eq(dutyTaskCompletions.taskId, dutyTasks.id))
    .innerJoin(users, eq(dutyTaskCompletions.userId, users.id))
    .where(and(
      eq(dutyTasks.groupId, parsed.data.groupId),
      eq(dutyTaskCompletions.cycleNumber, parsed.data.cycleNumber),
    ))
    .orderBy(asc(dutyTaskCompletions.completedAt));
}

export async function createGroup(name: string) {
  const parsed = groupInput.safeParse(name);
  if (!parsed.success) throw new Error("Nama grup harus berisi 2–80 karakter.");
  const { userId, db } = await context();
  await db.insert(users).values({ id: userId, name: (await auth())?.user?.name ?? "Anggota", email: (await auth())?.user?.email, image: (await auth())?.user?.image }).onConflictDoNothing();
  const [created] = await db.insert(groups).values({ name: parsed.data, inviteCode: crypto.randomUUID().slice(0, 8).toUpperCase(), createdBy: userId }).returning();
  await db.insert(groupMembers).values({ groupId: created.id, userId, role: "admin" });
  revalidatePath("/");
  return created.id;
}

export async function joinGroup(code: string) {
  const parsed = z.string().trim().min(4).max(20).safeParse(code);
  if (!parsed.success) throw new Error("Kode undangan tidak valid.");
  const { userId, db } = await context();
  const session = await auth();
  await db.insert(users).values({ id: userId, name: session?.user?.name ?? "Anggota", email: session?.user?.email, image: session?.user?.image }).onConflictDoNothing();
  const [group] = await db.select().from(groups).where(eq(groups.inviteCode, parsed.data.toUpperCase())).limit(1);
  if (!group) throw new Error("Kode undangan tidak ditemukan.");
  await db.insert(groupMembers).values({ groupId: group.id, userId, role: "member" }).onConflictDoNothing();
  revalidatePath("/");
  return group.id;
}

export async function addTask(groupId: string, input: { title: string; schedule?: string; dueAt?: string | null }) {
  const parsed = taskInput.safeParse(input);
  if (!parsed.success) throw new Error("Isi nama tugas (2–100 karakter) dan jadwal maksimal 40 karakter.");
  const { userId, db } = await context();
  const member = await requireMember(groupId, userId);
  if (member.role !== "admin") throw new Error("Hanya koordinator yang dapat menambah tugas.");
  const [position] = await db.select({ count: sql<number>`count(*)::int` }).from(dutyTasks).where(eq(dutyTasks.groupId, groupId));
  await db.insert(dutyTasks).values({
    groupId,
    title: parsed.data.title,
    scheduleLabel: parsed.data.schedule || null,
    dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
    orderIndex: position.count,
  });
  revalidatePath("/");
}

export async function removeTask(groupId: string, taskId: string) {
  const { userId, db } = await context();
  const member = await requireMember(groupId, userId);
  if (member.role !== "admin") throw new Error("Hanya koordinator yang dapat menghapus tugas.");
  await db.delete(dutyTasks).where(and(eq(dutyTasks.id, taskId), eq(dutyTasks.groupId, groupId)));
  revalidatePath("/");
}

export async function requestTaskSwap(groupId: string, taskId: string, targetId: string, reason?: string) {
  const parsed = taskSwapInput.safeParse({ groupId, taskId, targetId, reason });
  if (!parsed.success) throw new Error("Permintaan tukar piket tidak valid.");
  const { userId, db } = await context();
  await requireMember(parsed.data.groupId, userId);

  const [task] = await db.select({
    id: dutyTasks.id,
    title: dutyTasks.title,
    isCompleted: dutyTasks.isCompleted,
    cycleNumber: groups.cycleNumber,
  }).from(dutyTasks).innerJoin(groups, eq(dutyTasks.groupId, groups.id))
    .where(and(eq(dutyTasks.id, parsed.data.taskId), eq(dutyTasks.groupId, parsed.data.groupId))).limit(1);
  if (!task) throw new Error("Tugas tidak ditemukan.");
  if (task.isCompleted) throw new Error("Tugas yang sudah selesai tidak dapat ditukar.");

  const currentAssignees = await effectiveAssignees(db, task.id, task.cycleNumber);
  if (!currentAssignees.includes(userId)) throw new Error("Hanya petugas tugas ini yang dapat meminta tukar.");
  if (parsed.data.targetId === userId || currentAssignees.includes(parsed.data.targetId)) {
    throw new Error("Pilih anggota lain yang belum menjadi petugas tugas ini.");
  }
  const [target] = await db.select({ userId: groupMembers.userId }).from(groupMembers)
    .where(and(eq(groupMembers.groupId, parsed.data.groupId), eq(groupMembers.userId, parsed.data.targetId))).limit(1);
  if (!target) throw new Error("Anggota pengganti tidak ditemukan di grup ini.");

  const [activeRequest] = await db.select({ id: dutySwapRequests.id }).from(dutySwapRequests).where(and(
    eq(dutySwapRequests.taskId, task.id),
    eq(dutySwapRequests.cycleNumber, task.cycleNumber),
    inArray(dutySwapRequests.status, ["pending", "accepted"]),
  )).limit(1);
  if (activeRequest) throw new Error("Tugas ini sudah memiliki permintaan tukar aktif.");

  await db.insert(dutySwapRequests).values({
    groupId: parsed.data.groupId,
    taskId: task.id,
    cycleNumber: task.cycleNumber,
    requesterId: userId,
    targetId: target.userId,
    reason: parsed.data.reason || null,
    expiresAt: new Date(Date.now() + TASK_SWAP_EXPIRATION_MS),
  });
  await createNotification(db, target.userId, parsed.data.groupId, "swap_request",
    "Permintaan tukar piket",
    `Ada permintaan tukar untuk tugas "${task.title}".`);
  revalidatePath("/");
}

export async function respondToTaskSwap(requestId: string, accept: boolean) {
  const parsed = swapResponseInput.safeParse({ requestId, accept });
  if (!parsed.success) throw new Error("Respons tukar piket tidak valid.");
  const { userId, db } = await context();
  const [request] = await db.select().from(dutySwapRequests)
    .where(eq(dutySwapRequests.id, parsed.data.requestId)).limit(1);
  if (!request) throw new Error("Permintaan tukar tidak ditemukan.");
  await requireMember(request.groupId, userId);
  if (request.targetId !== userId) throw new Error("Hanya anggota yang diminta yang dapat merespons.");
  if (request.status !== "pending") throw new Error("Permintaan ini sudah tidak menunggu respons.");
  if (request.expiresAt <= new Date()) {
    await db.update(dutySwapRequests).set({ status: "expired", respondedAt: new Date() })
      .where(and(eq(dutySwapRequests.id, request.id), eq(dutySwapRequests.status, "pending")));
    revalidatePath("/");
    throw new Error("Permintaan tukar sudah kedaluwarsa.");
  }

  const [task] = await db.select({
    id: dutyTasks.id,
    title: dutyTasks.title,
    isCompleted: dutyTasks.isCompleted,
    cycleNumber: groups.cycleNumber,
  }).from(dutyTasks).innerJoin(groups, eq(dutyTasks.groupId, groups.id))
    .where(and(eq(dutyTasks.id, request.taskId), eq(dutyTasks.groupId, request.groupId))).limit(1);
  if (!task || task.cycleNumber !== request.cycleNumber || task.isCompleted) {
    await db.update(dutySwapRequests).set({ status: "expired", respondedAt: new Date() })
      .where(and(eq(dutySwapRequests.id, request.id), eq(dutySwapRequests.status, "pending")));
    revalidatePath("/");
    throw new Error("Permintaan sudah kedaluwarsa karena siklus berubah atau tugas selesai.");
  }

  if (!parsed.data.accept) {
    const [declined] = await db.update(dutySwapRequests).set({ status: "declined", respondedAt: new Date() })
      .where(and(eq(dutySwapRequests.id, request.id), eq(dutySwapRequests.status, "pending")))
      .returning({ id: dutySwapRequests.id });
    if (!declined) throw new Error("Permintaan sudah direspons.");
    await createNotification(db, request.requesterId, request.groupId, "swap_response",
      "Permintaan tukar ditolak",
      `Permintaan tukar untuk tugas "${task.title}" ditolak.`);
    revalidatePath("/");
    return;
  }

  const currentAssignees = await effectiveAssignees(db, task.id, task.cycleNumber);
  if (!currentAssignees.includes(request.requesterId) || currentAssignees.includes(request.targetId)) {
    await db.update(dutySwapRequests).set({ status: "expired", respondedAt: new Date() })
      .where(and(eq(dutySwapRequests.id, request.id), eq(dutySwapRequests.status, "pending")));
    revalidatePath("/");
    throw new Error("Petugas tugas sudah berubah; permintaan ini tidak dapat diterima.");
  }

  const [accepted] = await db.update(dutySwapRequests).set({ status: "accepted", respondedAt: new Date() })
    .where(and(
      eq(dutySwapRequests.id, request.id),
      eq(dutySwapRequests.status, "pending"),
      eq(dutySwapRequests.targetId, userId),
    )).returning({ id: dutySwapRequests.id });
  if (!accepted) throw new Error("Permintaan sudah direspons.");
  await createNotification(db, request.requesterId, request.groupId, "swap_response",
    "Permintaan tukar diterima",
    `Permintaan tukar untuk tugas "${task.title}" telah disetujui.`);
  revalidatePath("/");
}

export async function toggleTask(groupId: string, taskId: string, completed: boolean) {
  const { userId, db } = await context();
  await requireMember(groupId, userId);
  const [task] = await db.select({ id: dutyTasks.id, cycleNumber: groups.cycleNumber })
    .from(dutyTasks).innerJoin(groups, eq(dutyTasks.groupId, groups.id))
    .where(and(eq(dutyTasks.id, taskId), eq(dutyTasks.groupId, groupId))).limit(1);
  if (!task) throw new Error("Tugas tidak ditemukan.");
  const completedAt = new Date();
  await db.update(dutyTasks).set({ isCompleted: completed, completedAt: completed ? completedAt : null, completedBy: completed ? userId : null })
    .where(and(eq(dutyTasks.id, taskId), eq(dutyTasks.groupId, groupId)));
  if (completed) {
    await db.insert(dutyTaskCompletions).values({
      taskId: task.id,
      cycleNumber: task.cycleNumber,
      userId,
      points: 1,
      completedAt,
    }).onConflictDoUpdate({
      target: [dutyTaskCompletions.taskId, dutyTaskCompletions.cycleNumber],
      set: { userId, points: 1, completedAt },
    });
  } else {
    await db.delete(dutyTaskCompletions).where(and(
      eq(dutyTaskCompletions.taskId, task.id),
      eq(dutyTaskCompletions.cycleNumber, task.cycleNumber),
    ));
  }
  if (completed) {
    await db.update(dutySwapRequests).set({ status: "expired", respondedAt: completedAt }).where(and(
      eq(dutySwapRequests.taskId, task.id),
      eq(dutySwapRequests.cycleNumber, task.cycleNumber),
      eq(dutySwapRequests.status, "pending"),
    ));
  }
  revalidatePath("/");
}

export async function assignTask(groupId: string, taskId: string, memberIds: string[]) {
  const { userId, db } = await context();
  const member = await requireMember(groupId, userId);
  if (member.role !== "admin") throw new Error("Hanya koordinator yang dapat mengatur petugas.");
  const [task] = await db.select({ id: dutyTasks.id, cycleNumber: groups.cycleNumber })
    .from(dutyTasks).innerJoin(groups, eq(dutyTasks.groupId, groups.id))
    .where(and(eq(dutyTasks.id, taskId), eq(dutyTasks.groupId, groupId))).limit(1);
  if (!task) throw new Error("Tugas tidak ditemukan.");
  const validMembers = await db.select({ userId: groupMembers.userId }).from(groupMembers).where(and(eq(groupMembers.groupId, groupId), inArray(groupMembers.userId, memberIds)));
  await db.delete(dutyAssignments).where(eq(dutyAssignments.taskId, taskId));
  if (validMembers.length) await db.insert(dutyAssignments).values(validMembers.map((m) => ({ taskId, userId: m.userId }))).onConflictDoNothing();
  await db.update(dutySwapRequests).set({ status: "expired", respondedAt: new Date() }).where(and(
    eq(dutySwapRequests.taskId, taskId),
    eq(dutySwapRequests.cycleNumber, task.cycleNumber),
    inArray(dutySwapRequests.status, ["pending", "accepted"]),
  ));
  revalidatePath("/");
}

export async function randomizeTasks(groupId: string) {
  const { userId, db } = await context();
  const member = await requireMember(groupId, userId);
  if (member.role !== "admin") throw new Error("Hanya koordinator yang dapat membagi tugas.");
  const members = await db.select({ userId: groupMembers.userId }).from(groupMembers).where(eq(groupMembers.groupId, groupId)).orderBy(asc(groupMembers.joinedAt));
  const tasks = await db.select({ id: dutyTasks.id, isCompleted: dutyTasks.isCompleted })
    .from(dutyTasks).where(eq(dutyTasks.groupId, groupId)).orderBy(asc(dutyTasks.orderIndex));
  if (!members.length || !tasks.length) throw new Error("Tambahkan anggota dan tugas terlebih dahulu.");
  const openTasks = tasks.filter((task) => !task.isCompleted);
  if (!openTasks.length) throw new Error("Semua tugas sudah selesai. Reset siklus sebelum membagi ulang.");
  const completionTotals = await db.select({
    userId: dutyTaskCompletions.userId,
    points: sql<number>`coalesce(sum(${dutyTaskCompletions.points}), 0)::int`,
  }).from(dutyTaskCompletions).innerJoin(dutyTasks, eq(dutyTaskCompletions.taskId, dutyTasks.id))
    .where(eq(dutyTasks.groupId, groupId)).groupBy(dutyTaskCompletions.userId);
  const workload = new Map(members.map((member) => [
    member.userId,
    completionTotals.find((row) => row.userId === member.userId)?.points ?? 0,
  ]));
  const [group] = await db.select({ cycleNumber: groups.cycleNumber }).from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!group) throw new Error("Grup tidak ditemukan.");
  await db.update(dutySwapRequests).set({ status: "expired", respondedAt: new Date() }).where(and(
    eq(dutySwapRequests.groupId, groupId),
    eq(dutySwapRequests.cycleNumber, group.cycleNumber),
    inArray(dutySwapRequests.status, ["pending", "accepted"]),
  ));
  for (const task of openTasks) {
    const minWorkload = Math.min(...members.map((member) => workload.get(member.userId) ?? 0));
    const candidates = members.filter((member) => workload.get(member.userId) === minWorkload);
    const assigned = candidates[Math.floor(Math.random() * candidates.length)];
    await db.delete(dutyAssignments).where(eq(dutyAssignments.taskId, task.id));
    await db.insert(dutyAssignments).values({ taskId: task.id, userId: assigned.userId }).onConflictDoNothing();
    workload.set(assigned.userId, minWorkload + 1);
  }
  revalidatePath("/");
}

export async function saveTaskProof(groupId: string, taskId: string, proofUrl: string, proofNote: string) {
  const parsed = z.object({
    proofUrl: z.string().trim().url().max(500).optional().or(z.literal("")),
    proofNote: z.string().trim().max(300),
  }).safeParse({ proofUrl, proofNote });
  if (!parsed.success) throw new Error("Tautan atau catatan bukti tidak valid.");
  const { userId, db } = await context();
  await requireMember(groupId, userId);
  const [task] = await db.select({ id: dutyTasks.id }).from(dutyTasks)
    .where(and(eq(dutyTasks.id, taskId), eq(dutyTasks.groupId, groupId))).limit(1);
  if (!task) throw new Error("Tugas tidak ditemukan.");
  await db.update(dutyTasks).set({
    proofUrl: parsed.data.proofUrl || null,
    proofNote: parsed.data.proofNote || null,
  }).where(eq(dutyTasks.id, taskId));
  revalidatePath("/");
}

export async function markNotificationsRead(notificationIds: string[]) {
  const { userId, db } = await context();
  const ids = notificationIds.filter((id) => z.string().uuid().safeParse(id).success);
  if (!ids.length) return;
  await db.update(appNotifications).set({ readAt: new Date() })
    .where(and(eq(appNotifications.userId, userId), inArray(appNotifications.id, ids)));
  revalidatePath("/");
}

export async function setCycleSchedule(groupId: string, interval: "manual" | "daily" | "weekly" | "monthly") {
  const { userId, db } = await context();
  const member = await requireMember(groupId, userId);
  if (member.role !== "admin") throw new Error("Hanya koordinator yang dapat mengatur siklus.");
  const now = new Date();
  const next = interval === "manual" ? null : new Date(now);
  if (next) {
    if (interval === "daily") next.setDate(next.getDate() + 1);
    if (interval === "weekly") next.setDate(next.getDate() + 7);
    if (interval === "monthly") next.setMonth(next.getMonth() + 1);
  }
  await db.update(groups).set({ cycleInterval: interval, nextCycleAt: next }).where(eq(groups.id, groupId));
  revalidatePath("/");
}

export async function resetTasks(groupId: string) {
  const { userId, db } = await context();
  const member = await requireMember(groupId, userId);
  if (member.role !== "admin") throw new Error("Hanya koordinator yang dapat mereset siklus.");
  const [group] = await db.select({ cycleNumber: groups.cycleNumber }).from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!group) throw new Error("Grup tidak ditemukan.");
  await db.update(dutySwapRequests).set({ status: "expired", respondedAt: new Date() }).where(and(
    eq(dutySwapRequests.groupId, groupId),
    eq(dutySwapRequests.cycleNumber, group.cycleNumber),
    eq(dutySwapRequests.status, "pending"),
  ));
  await db.update(dutyTasks).set({ isCompleted: false, completedAt: null, completedBy: null }).where(eq(dutyTasks.groupId, groupId));
  await db.update(groups).set({ cycleNumber: sql`${groups.cycleNumber} + 1` }).where(eq(groups.id, groupId));
  revalidatePath("/");
}
