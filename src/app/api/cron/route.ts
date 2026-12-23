import { and, asc, eq, lt, lte, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  appNotifications,
  dutyAssignments,
  dutySwapRequests,
  dutyTaskCompletions,
  dutyTasks,
  groupMembers,
  groups,
} from "@/db/schema";

export async function GET(request: Request) {
  if (!db) return NextResponse.json({ error: "DATABASE_URL belum diatur" }, { status: 503 });
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();

  await db.update(dutySwapRequests).set({ status: "expired", respondedAt: now })
    .where(and(eq(dutySwapRequests.status, "pending"), lt(dutySwapRequests.expiresAt, now)));

  const dueTasks = await db.select({
    taskId: dutyTasks.id,
    taskTitle: dutyTasks.title,
    groupId: dutyTasks.groupId,
    dueAt: dutyTasks.dueAt,
  }).from(dutyTasks)
    .where(and(
      eq(dutyTasks.isCompleted, false),
      lte(dutyTasks.dueAt, new Date(now.getTime() + 60 * 60 * 1000)),
    ));

  for (const task of dueTasks) {
    const assignees = await db.select({ userId: dutyAssignments.userId })
      .from(dutyAssignments).where(eq(dutyAssignments.taskId, task.taskId));
    for (const assignee of assignees) {
      await db.insert(appNotifications).values({
        userId: assignee.userId,
        groupId: task.groupId,
        type: "task_reminder",
        title: "Pengingat tugas",
        body: `"${task.taskTitle}" jatuh tempo pada ${task.dueAt ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(task.dueAt) : "waktu yang ditentukan"}.`,
      });
    }
  }

  const recurringGroups = await db.select()
    .from(groups)
    .where(and(
      inArray(groups.cycleInterval, ["daily", "weekly", "monthly"]),
      lte(groups.nextCycleAt, now),
    ));

  let resetCount = 0;
  for (const group of recurringGroups) {
    await db.update(dutySwapRequests).set({ status: "expired", respondedAt: now })
      .where(and(
        eq(dutySwapRequests.groupId, group.id),
        eq(dutySwapRequests.cycleNumber, group.cycleNumber),
        inArray(dutySwapRequests.status, ["pending", "accepted"]),
      ));
    await db.update(dutyTasks).set({ isCompleted: false, completedAt: null, completedBy: null })
      .where(eq(dutyTasks.groupId, group.id));
    await db.update(groups).set({
      cycleNumber: group.cycleNumber + 1,
      nextCycleAt: (() => {
        const next = new Date(now);
        if (group.cycleInterval === "daily") next.setDate(next.getDate() + 1);
        if (group.cycleInterval === "weekly") next.setDate(next.getDate() + 7);
        if (group.cycleInterval === "monthly") next.setMonth(next.getMonth() + 1);
        return next;
      })(),
    }).where(eq(groups.id, group.id));

    const members = await db.select({ userId: groupMembers.userId })
      .from(groupMembers).where(eq(groupMembers.groupId, group.id)).orderBy(asc(groupMembers.joinedAt));
    const tasks = await db.select({ id: dutyTasks.id })
      .from(dutyTasks).where(eq(dutyTasks.groupId, group.id)).orderBy(asc(dutyTasks.orderIndex));
    const totals = await db.select({
      userId: dutyTaskCompletions.userId,
    }).from(dutyTaskCompletions)
      .innerJoin(dutyTasks, eq(dutyTaskCompletions.taskId, dutyTasks.id))
      .where(eq(dutyTasks.groupId, group.id));
    const workload = new Map(members.map((member) => [member.userId, totals.filter((row) => row.userId === member.userId).length]));

    for (const task of tasks) {
      if (!members.length) break;
      const minimum = Math.min(...members.map((member) => workload.get(member.userId) ?? 0));
      const candidates = members.filter((member) => (workload.get(member.userId) ?? 0) === minimum);
      const assigned = candidates[Math.floor(Math.random() * candidates.length)];
      await db.delete(dutyAssignments).where(eq(dutyAssignments.taskId, task.id));
      await db.insert(dutyAssignments).values({ taskId: task.id, userId: assigned.userId }).onConflictDoNothing();
      workload.set(assigned.userId, minimum + 1);
    }

    for (const member of members) {
      await db.insert(appNotifications).values({
        userId: member.userId,
        groupId: group.id,
        type: "cycle_reset",
        title: "Siklus baru dimulai",
        body: `Siklus ${group.cycleNumber + 1} telah dimulai secara otomatis.`,
      });
    }
    resetCount++;
  }

  return NextResponse.json({ expiredAt: now.toISOString(), resetCount, dueTaskCount: dueTasks.length });
}
