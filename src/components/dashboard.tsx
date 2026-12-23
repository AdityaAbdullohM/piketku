"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { animate } from "animejs";
import { addTask, assignTask, createGroup, getCycleHistory, getDashboard, joinGroup, markNotificationsRead, randomizeTasks, removeTask, requestTaskSwap, resetTasks, respondToTaskSwap, saveTaskProof, setCycleSchedule, toggleTask } from "@/app/actions";
import { BrandMark, BrandWordmark } from "@/components/brand";
import { LogoutButton } from "@/components/logout-button";
import { useAnimeEntrance } from "@/components/use-anime-entrance";

type User = { id: string; name: string; email: string; image: string };
type Member = { id: string; name: string | null; email: string | null; image: string | null; points: number };
type SwapRequest = { id: string; taskId: string; requesterId: string; targetId: string; reason: string | null; status: "pending" | "accepted" | "declined" | "expired"; expiresAt: Date };
type Task = { id: string; title: string; schedule: string | null; dueAt: Date | null; proofUrl: string | null; proofNote: string | null; completed: boolean; completedAt: Date | null; completedBy: string | null; order: number; assignments: string[]; swapRequests: SwapRequest[] };
type CycleCompletion = { taskId: string; taskTitle: string; memberName: string | null; points: number; completedAt: Date };
type AppNotification = { id: string; type: string; title: string; body: string; link: string | null; readAt: Date | null; createdAt: Date };
type Board = { user: { id: string; name: string | null; email: string | null; image: string | null } | null; group: { id: string; name: string; inviteCode: string; role: string; cycleNumber: number; cycleInterval: "manual" | "daily" | "weekly" | "monthly"; nextCycleAt: Date | null } | null; groups: { groupId: string; name: string; inviteCode: string; role: string; cycleNumber: number; cycleInterval: "manual" | "daily" | "weekly" | "monthly"; nextCycleAt: Date | null }[]; members: Member[]; tasks: Task[]; notifications: AppNotification[] };
const DAYS = ["Semua", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const FILTERS = [...DAYS, "Shift Pagi", "Shift Sore", "Tanpa jadwal"];

export function Dashboard({ user, inviteCode }: { user: User; inviteCode?: string }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string>();
  const [filter, setFilter] = useState("Semua");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "completed">("all");
  const [memberFilter, setMemberFilter] = useState("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [dialog, setDialog] = useState<"group" | "join" | "task" | "cycle" | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, startTransition] = useTransition();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyCycle, setHistoryCycle] = useState("");
  const [historyRows, setHistoryRows] = useState<CycleCompletion[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const entranceRef = useAnimeEntrance<HTMLElement>(board ? (board.group ? ".page-header, .progress-card, .task-toolbar, .list-heading, .right-rail > *" : ".topbar, .welcome-card") : null, board?.group?.id ?? (board ? "welcome" : "loading"));
  const refresh = useCallback(async (groupId?: string) => {
    try { setBoard(await getDashboard(groupId) as Board); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Gagal memuat data."); }
  }, []);
  useEffect(() => { void refresh(); if (inviteCode) setDialog("join"); }, [refresh, inviteCode]);
  useEffect(() => {
    if (!board?.tasks?.length || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const task of board.tasks) {
      if (task.completed || !task.dueAt || !task.assignments.includes(user.id)) continue;
      const remaining = new Date(task.dueAt).getTime() - Date.now();
      if (remaining > 0 && remaining <= 60 * 60 * 1000) {
        new Notification(`Pengingat: ${task.title}`, { body: `Tugas akan jatuh tempo pada ${new Intl.DateTimeFormat("id-ID", { dateStyle: "short", timeStyle: "short" }).format(new Date(task.dueAt))}.` });
      }
    }
  }, [board, user.id]);
  const run = (action: () => Promise<unknown>, success?: string) => startTransition(async () => {
    const previous = board;
    try { const result = await action(); if (success) setNotice(success); const groupId = typeof result === "string" ? result : selectedGroupId; if (typeof result === "string" && result !== board?.group?.id) { setHistoryOpen(false); setHistoryRows([]); setHistoryCycle(""); setMemberFilter("all"); } setSelectedGroupId(groupId); await refresh(groupId); setDialog(null); }
    catch (error) { if (previous) setBoard(previous); setNotice(error instanceof Error ? error.message : "Terjadi kesalahan."); }
  });
  const selectGroup = (groupId: string) => {
    setSelectedGroupId(groupId);
    setHistoryOpen(false);
    setHistoryRows([]);
    setHistoryCycle("");
    setMemberFilter("all");
    void refresh(groupId);
  };
  const loadHistory = async (cycleNumber: number) => {
    if (!board?.group) return;
    setHistoryBusy(true);
    setHistoryRows([]);
    try {
      setHistoryRows(await getCycleHistory(board.group.id, cycleNumber) as CycleCompletion[]);
      setHistoryCycle(String(cycleNumber));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal memuat riwayat siklus.");
    } finally {
      setHistoryBusy(false);
    }
  };
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = useMemo(() => (board?.tasks ?? []).filter((task) => {
    const matchesDay = filter === "Semua" || (filter === "Tanpa jadwal" ? !task.schedule : task.schedule === filter || task.schedule?.toLowerCase().includes(filter.toLowerCase()));
    const matchesSearch = !normalizedQuery || task.title.toLowerCase().includes(normalizedQuery) || task.schedule?.toLowerCase().includes(normalizedQuery);
    const matchesStatus = statusFilter === "all" || (statusFilter === "completed" ? task.completed : !task.completed);
    const matchesMember = memberFilter === "all" || task.assignments.includes(memberFilter);
    return matchesDay && matchesSearch && matchesStatus && matchesMember && (!mineOnly || task.assignments.includes(user.id));
  }), [board, filter, memberFilter, mineOnly, normalizedQuery, statusFilter, user.id]);
  const doneCount = filtered.filter((task) => task.completed).length;
  const percent = filtered.length ? Math.round(doneCount / filtered.length * 100) : 0;
  const emptyTitle = searchQuery.trim()
    ? "Tugas tidak ditemukan"
    : statusFilter !== "all"
      ? "Tidak ada tugas dengan status ini"
      : memberFilter !== "all"
        ? "Tidak ada tugas untuk anggota ini"
        : mineOnly
          ? "Belum ada tugas untukmu"
          : "Belum ada tugas di sini";
  const emptyDescription = searchQuery.trim() || statusFilter !== "all" || memberFilter !== "all"
    ? "Coba ubah pencarian atau filter yang dipilih."
    : mineOnly
      ? "Coba lihat semua tugas atau minta koordinator menambahkanmu."
      : "Tambahkan tugas pertamamu untuk mulai mengatur piket.";
  const admin = board?.group?.role === "admin";
  const workloadOrder = board ? [...board.members].sort((left, right) => left.points - right.points || (left.name ?? "").localeCompare(right.name ?? "")) : [];

  if (!board && !notice) return <main className="loading-screen" ref={entranceRef}><BrandMark /><div className="loading-line" />Menyiapkan papan piketmu…</main>;
  if (!board?.group) return <main className="welcome-screen" ref={entranceRef}>
    <nav className="topbar"><Brand /><div className="user-chip"><Avatar user={user} /><span>{user.name}</span><LogoutButton /></div></nav>
    <section className="welcome-card"><div className="welcome-illustration"><div className="sun" /><div className="plant plant-a">✳</div><div className="plant plant-b">✿</div><div className="check-paper"><span>✓</span><i /><i /><i /></div></div>
      <span className="eyebrow">SELAMAT DATANG DI PIKETKU</span><h1>Rutinitas bareng,<br /><em>jadi lebih ringan.</em></h1><p>Buat ruang piket untuk rumah atau timmu, lalu undang semua orang untuk berbagi tugas.</p>
      <div className="welcome-actions"><button className="button primary" onClick={() => setDialog("group")}><Icon name="plus" /> Buat grup baru</button><button className="button secondary" onClick={() => setDialog("join")}><Icon name="link" /> Gabung dengan kode</button></div>
      <div className="tiny-note"><Icon name="spark" /> Gratis dan siap dipakai bersama</div>
    </section>{notice && <Toast text={notice} onClose={() => setNotice("")} />}{dialog && <Modal mode={dialog} close={() => setDialog(null)} run={run} inviteCode={inviteCode} />}
  </main>;

  const copyInvite = async () => { await navigator.clipboard.writeText(`${location.origin}/?gabung=${board.group!.inviteCode}`); setNotice("Tautan undangan disalin!"); };
  return <main className="app-shell" ref={entranceRef}>
    <aside className="sidebar"><SidebarBrand /><div className="side-section"><span className="side-label">RUANG KAMU</span>{board.groups.map((group) => <button key={group.groupId} className={group.groupId === board.group?.id ? "space-row active" : "space-row"} onClick={() => selectGroup(group.groupId)}><span className="space-dot" />{group.name}</button>)}<div className="space-actions"><button onClick={() => setDialog("group")}><Icon name="plus" /> Buat grup</button><button onClick={() => setDialog("join")}><Icon name="link" /> Gabung grup</button></div></div>
      <div className="side-spacer" /><div className="sidebar-bottom"><div className="sidebar-user"><Avatar user={user} /><div className="sidebar-user-copy"><strong>{user.name}</strong><span>{admin ? "Koordinator" : "Anggota"}</span></div><LogoutButton /></div></div>
    </aside>
    <section className="main-column"><header className="page-header"><div><div className="breadcrumb">RUANG PIKET <span>/</span> <b>{board.group.name.toUpperCase()}</b></div><h1>Papan piket</h1><p>Pilih hari atau shift untuk melihat tugas yang sesuai.</p></div><div className="header-actions"><select className="mobile-group-select" aria-label="Pilih grup" value={board.group.id} onChange={(event) => selectGroup(event.target.value)}>{board.groups.map((group) => <option key={group.groupId} value={group.groupId}>{group.name}</option>)}</select><button className="group-action" onClick={() => setDialog("group")} title="Buat grup"><Icon name="plus" /></button><button className="group-action" onClick={() => setDialog("join")} title="Gabung grup"><Icon name="link" /></button><button className="button secondary invite-button" onClick={() => void copyInvite()}><Icon name="link" /> Undang teman</button><button className="user-avatar-button" title={user.name}><Avatar user={user} /></button></div></header>
      <div className="content-grid"><div className="task-column"><section className="progress-card"><div className="progress-top"><div><span className="eyebrow">PROGRES TUGAS</span><div className="progress-number">{doneCount}<span>dari {filtered.length} selesai</span></div></div><div className="progress-percent">{percent}%</div></div><div className="progress-track" role="progressbar" aria-label="Progres tugas selesai" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }} /></div><div className="progress-caption"><span><i className="dot-sage" /> {doneCount} selesai</span><span>{filtered.length - doneCount} tersisa</span></div></section>
        <div className="task-searchbar">
          <input type="search" aria-label="Cari nama tugas atau jadwal" placeholder="Cari nama tugas atau jadwal…" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
          <select aria-label="Filter status tugas" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value === "open" || event.target.value === "completed" ? event.target.value : "all")}>
            <option value="all">Semua status</option>
            <option value="open">Belum selesai</option>
            <option value="completed">Selesai</option>
          </select>
          <select aria-label="Filter berdasarkan anggota" value={memberFilter} onChange={(event) => setMemberFilter(event.target.value)}>
            <option value="all">Semua anggota</option>
            {board.members.map((member) => <option key={member.id} value={member.id}>{member.name ?? member.email ?? "Anggota"}</option>)}
          </select>
        </div>
        <div className="task-toolbar"><div className="tabs" role="group" aria-label="Filter jadwal">{FILTERS.map((day) => <button key={day} type="button" aria-pressed={filter === day} className={filter === day ? "tab selected" : "tab"} onClick={() => setFilter(day)}>{day}</button>)}</div><button type="button" aria-pressed={mineOnly} className={mineOnly ? "mine-toggle on" : "mine-toggle"} onClick={() => setMineOnly(!mineOnly)}><span className="toggle-dot" /> Tugas saya</button></div>
        <div className="task-list"><div className="list-heading"><span>{searchQuery.trim() || statusFilter !== "all" || memberFilter !== "all" ? "HASIL FILTER" : filter === "Semua" ? "DAFTAR TUGAS" : filter.toUpperCase()}</span><span>{filtered.length} TUGAS</span></div>
          {filtered.length ? filtered.map((task) => <TaskCard key={task.id} task={task} members={board.members} userId={user.id} groupId={board.group!.id} admin={!!admin} busy={busy} onToggle={(next) => { setBoard((old) => old ? { ...old, tasks: old.tasks.map((t) => t.id === task.id ? { ...t, completed: next, completedAt: next ? new Date() : null, completedBy: next ? user.id : null } : t) } : old); run(() => toggleTask(board.group!.id, task.id, next)); }} onAssign={(ids) => run(() => assignTask(board.group!.id, task.id, ids))} onRequestSwap={(targetId, reason) => run(() => requestTaskSwap(board.group!.id, task.id, targetId, reason), "Permintaan tukar dikirim.")} onRespondToSwap={(requestId, accept) => run(() => respondToTaskSwap(requestId, accept), accept ? "Tukar piket disetujui." : "Permintaan tukar ditolak.")} onDelete={() => { if (confirm(`Hapus tugas “${task.title}”?`)) run(() => removeTask(board.group!.id, task.id), "Tugas dihapus."); }} />) : <div className="empty-tasks"><span>☼</span><strong>{emptyTitle}</strong><p>{emptyDescription}</p></div>}
          {admin && <button className="add-task-row" onClick={() => setDialog("task")}><span>＋</span> Tambah tugas baru</button>}
        </div>
        {board.group.cycleNumber > 1 && <section className="history-card">
          <div className="history-heading"><div><span className="eyebrow">ARSIP PIKET</span><h3>Riwayat siklus</h3></div>
            <button type="button" className="history-toggle" aria-expanded={historyOpen} onClick={() => {
              if (historyOpen) { setHistoryOpen(false); return; }
              const previousCycle = board.group!.cycleNumber - 1;
              setHistoryOpen(true);
              setHistoryCycle(String(previousCycle));
              void loadHistory(previousCycle);
            }}>{historyOpen ? "Tutup" : "Lihat riwayat"}</button>
          </div>
          {historyOpen && <>
            <form className="history-controls" onSubmit={(event) => {
              event.preventDefault();
              const cycleNumber = Number(historyCycle);
              if (Number.isInteger(cycleNumber)) void loadHistory(cycleNumber);
            }}>
              <label htmlFor="history-cycle-number">Siklus</label>
              <input id="history-cycle-number" type="number" min={1} max={board.group.cycleNumber - 1} required value={historyCycle} onChange={(event) => setHistoryCycle(event.target.value)} />
              <button className="button secondary" type="submit" disabled={historyBusy || !historyCycle}>{historyBusy ? "Memuat…" : "Tampilkan"}</button>
            </form>
            {historyBusy ? <p className="history-empty">Memuat riwayat…</p> : historyRows.length ? <ol className="history-list">
              {historyRows.map((completion) => <li key={`${completion.taskId}-${completion.completedAt}`}>
                <div><strong>{completion.taskTitle}</strong><span>{completion.memberName ?? "Anggota"} · {completion.points} poin</span></div>
                <time dateTime={new Date(completion.completedAt).toISOString()}>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(completion.completedAt))}</time>
              </li>)}
            </ol> : <p className="history-empty">Belum ada tugas selesai pada siklus ini.</p>}
          </>}
        </section>}
        </div>
        <aside className="right-rail">
          <section className="team-card">
            <div className="rail-heading"><div><span className="eyebrow">NOTIFIKASI</span><h3>{board.notifications.filter((item) => !item.readAt).length ? `${board.notifications.filter((item) => !item.readAt).length} baru` : "Semua terbaca"}</h3></div>
              {typeof Notification !== "undefined" && Notification.permission === "default" && <button className="round-icon" title="Aktifkan pengingat browser" onClick={() => void Notification.requestPermission()}><Icon name="sun" /></button>}
              {board.notifications.some((item) => !item.readAt) && <button className="round-icon" title="Tandai semua dibaca" onClick={() => run(() => markNotificationsRead(board.notifications.filter((item) => !item.readAt).map((item) => item.id)), "Notifikasi ditandai dibaca.")}><Icon name="check" /></button>}
            </div>
            <div className="member-list">{board.notifications.slice(0, 5).map((item) => <button className={item.readAt ? "member-row notification-item" : "member-row notification-item notification-unread"} key={item.id} onClick={() => run(() => markNotificationsRead([item.id]))}><div className="member-copy"><strong>{item.title}</strong><span>{item.body}</span></div></button>)}</div>
          </section>
          <section className="team-card"><div className="rail-heading"><div><span className="eyebrow">ANGGOTA</span><h3>Anggota grup <span>{board.members.length}</span></h3></div><button className="round-icon" onClick={() => void copyInvite()} title="Undang anggota"><Icon name="plus" /></button></div><div className="member-list">{board.members.map((member, index) => <div className="member-row" key={member.id}><Avatar user={{ ...member, name: member.name ?? member.email ?? "Anggota" }} small/><div className="member-copy"><strong>{member.name ?? "Anggota"}{member.id === user.id && <small>Kamu</small>}</strong><span>{board.group?.role === "admin" && index === 0 ? "Koordinator" : "Anggota piket"}</span></div></div>)}</div><button className="invite-link" onClick={() => void copyInvite()}><Icon name="link" /> Bagikan tautan undangan <Icon name="arrow" /></button></section>
          <section className="fairness-card"><div className="fairness-heading"><div><span className="eyebrow">NERACA TUGAS</span><h3>Beban selesai</h3></div><span>1 tugas = 1 poin</span></div><ol>{workloadOrder.map((member) => <li key={member.id}><span>{member.name ?? member.email ?? "Anggota"}{member.id === user.id && <small>Kamu</small>}</span><b>{member.points}</b></li>)}</ol><p>Pengacakan berikutnya memprioritaskan anggota dengan poin lebih rendah.</p></section>
          {admin && <section className="admin-card"><div className="admin-heading"><span className="eyebrow">PENGELOLAAN GRUP</span><span className="admin-lock"><Icon name="lock" /></span></div><button onClick={() => run(() => randomizeTasks(board.group!.id), "Tugas dibagikan merata!")}><span className="action-icon green"><Icon name="shuffle" /></span><span><b>Acak pembagian</b><small>Bagikan tugas secara adil</small></span><Icon name="arrow" /></button><button onClick={() => setDialog("cycle")}><span className="action-icon neutral"><Icon name="reset" /></span><span><b>Jadwal siklus</b><small>{board.group.cycleInterval === "manual" ? "Reset manual" : `Otomatis ${board.group.cycleInterval}`}</small></span><Icon name="arrow" /></button><button onClick={() => { if (confirm("Reset semua centang untuk memulai siklus baru?")) run(() => resetTasks(board.group!.id), "Siklus baru dimulai."); }}><span className="action-icon neutral"><Icon name="reset" /></span><span><b>Reset siklus</b><small>Hapus semua centang tugas</small></span><Icon name="arrow" /></button></section>}
        </aside></div>
      <footer className="page-footer"><span>PIKETKU · JADWAL PIKET</span><button onClick={() => navigator.clipboard.writeText(board.group!.inviteCode).then(() => setNotice("Kode undangan disalin!"))}>KODE GRUP <b>{board.group.inviteCode}</b></button></footer>
    </section>{notice && <Toast text={notice} onClose={() => setNotice("")} />}{dialog && <Modal mode={dialog} close={() => setDialog(null)} run={run} groupId={board.group?.id} inviteCode={inviteCode} cycleInterval={board.group.cycleInterval} />}
  </main>;
}

function TaskCard({
  task, members, userId, groupId, admin, busy, onToggle, onAssign, onRequestSwap, onRespondToSwap, onDelete,
}: {
  task: Task;
  members: Member[];
  userId: string;
  groupId: string;
  admin: boolean;
  busy: boolean;
  onToggle: (value: boolean) => void;
  onAssign: (ids: string[]) => void;
  onRequestSwap: (targetId: string, reason: string) => void;
  onRespondToSwap: (requestId: string, accept: boolean) => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [reason, setReason] = useState("");
  const [proofOpen, setProofOpen] = useState(false);
  const [proofUrl, setProofUrl] = useState(task.proofUrl ?? "");
  const [proofNote, setProofNote] = useState(task.proofNote ?? "");
  const entranceRef = useAnimeEntrance<HTMLElement>(null);
  const assigned = members.filter((member) => task.assignments.includes(member.id));
  const completer = members.find((member) => member.id === task.completedBy);
  const pendingSwap = task.swapRequests.find((swap) => swap.status === "pending");
  const incomingSwap = pendingSwap?.targetId === userId ? pendingSwap : undefined;
  const outgoingSwap = pendingSwap?.requesterId === userId ? pendingSwap : undefined;
  const swapExpiration = incomingSwap || outgoingSwap
    ? new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(new Date((incomingSwap ?? outgoingSwap)!.expiresAt))
    : null;
  const acceptedSwap = task.swapRequests.find((swap) => swap.status === "accepted");
  const availableMembers = members.filter((member) => member.id !== userId && !task.assignments.includes(member.id));
  const canRequestSwap = task.assignments.includes(userId) && !task.completed && !pendingSwap && !acceptedSwap && availableMembers.length > 0;
  const requester = members.find((member) => member.id === incomingSwap?.requesterId);
  const target = members.find((member) => member.id === outgoingSwap?.targetId);
  const acceptedRequester = members.find((member) => member.id === acceptedSwap?.requesterId);
  const acceptedTarget = members.find((member) => member.id === acceptedSwap?.targetId);
  const submitSwap = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!targetId) return;
    onRequestSwap(targetId, reason);
    setSwapOpen(false);
    setTargetId("");
    setReason("");
  };

  return <article className={task.completed ? "task-card completed" : "task-card"} ref={entranceRef}>
    <button className="check-button" type="button" aria-label={task.completed ? "Tandai belum selesai" : "Tandai selesai"} aria-pressed={task.completed} disabled={busy} onClick={(event) => { if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) animate(event.currentTarget, { scale: [1, .92, 1], duration: 260, ease: "out(4)" }); onToggle(!task.completed); }}>{task.completed && <Icon name="check" />}</button>
    <div className="task-main">
      <div className="task-title-row"><h3>{task.title}</h3>{task.completed && <span className="done-pill">SELESAI</span>}</div>
      <div className="task-meta">
        {task.schedule && <span className="schedule-pill"><Icon name="sun" />{task.schedule}</span>}
        <span className="assignee-stack">{assigned.slice(0, 3).map((member, i) => <Avatar key={member.id} user={{ ...member, name: member.name ?? "Anggota" }} small overlap={i > 0} />)}{assigned.length > 3 && <i>+{assigned.length - 3}</i>}{assigned.length === 0 && <span className="unassigned">Belum ada petugas</span>}</span>
        <span className="assignee-names">{task.completed && completer ? `Selesai oleh ${completer.name ?? "Anggota"}` : assigned.map((member) => (member.name ?? "Anggota").split(" ")[0]).join(", ")}{task.completed && task.completedAt && <span className="completion-time"> · pukul {new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(new Date(task.completedAt))}</span>}</span>
      </div>
      {task.dueAt && <p className={new Date(task.dueAt).getTime() < Date.now() && !task.completed ? "deadline-overdue" : "deadline-label"}>Deadline: {new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(task.dueAt))}</p>}
      {(task.proofUrl || task.proofNote) && <p className="proof-summary">{task.proofUrl ? <a href={task.proofUrl} target="_blank" rel="noreferrer">Lihat bukti</a> : null}{task.proofNote ? ` ${task.proofNote}` : ""}</p>}
      {(task.assignments.includes(userId) || admin) && <div className="proof-control">
        <button className="swap-trigger" type="button" aria-expanded={proofOpen} onClick={() => setProofOpen(!proofOpen)}>Tambahkan bukti</button>
        {proofOpen && <form className="swap-form" onSubmit={(event) => {
          event.preventDefault();
          saveTaskProof(groupId, task.id, proofUrl, proofNote).then(() => setProofOpen(false));
        }}>
          <label>Tautan bukti<input type="url" value={proofUrl} onChange={(event) => setProofUrl(event.target.value)} placeholder="https://..." /></label>
          <label>Catatan<input value={proofNote} onChange={(event) => setProofNote(event.target.value)} maxLength={300} /></label>
          <div className="swap-form-actions"><button className="button primary mini" type="submit" disabled={busy}>Simpan bukti</button><button className="button secondary mini" type="button" onClick={() => setProofOpen(false)}>Batal</button></div>
        </form>}
      </div>}
      {incomingSwap && <div className="swap-response">
        <div><strong>{requester?.name ?? requester?.email ?? "Anggota"} meminta pengganti</strong>{incomingSwap.reason && <span>{incomingSwap.reason}</span>}</div>
        <div className="swap-response-actions">
          <button className="button primary mini" type="button" disabled={busy} onClick={() => onRespondToSwap(incomingSwap.id, true)}>Terima</button>
          <button className="button secondary mini" type="button" disabled={busy} onClick={() => onRespondToSwap(incomingSwap.id, false)}>Tolak</button>
        </div>
      </div>}
      {outgoingSwap && <p className="swap-status">Menunggu jawaban {target?.name ?? target?.email ?? "anggota"} sampai pukul {swapExpiration}.</p>}
      {acceptedSwap && <p className="swap-status">Tukar disetujui: {acceptedTarget?.name ?? acceptedTarget?.email ?? "pengganti"} menggantikan {acceptedRequester?.name ?? acceptedRequester?.email ?? "petugas"} untuk siklus ini.</p>}
      {canRequestSwap && <div className="swap-request">
        <button className="swap-trigger" type="button" aria-expanded={swapOpen} onClick={() => setSwapOpen(!swapOpen)}>Minta tukar piket</button>
        {swapOpen && <form className="swap-form" onSubmit={submitSwap}>
          <label>Anggota pengganti
            <select value={targetId} onChange={(event) => setTargetId(event.target.value)} required>
              <option value="">Pilih anggota</option>
              {availableMembers.map((member) => <option key={member.id} value={member.id}>{member.name ?? member.email ?? "Anggota"}</option>)}
            </select>
          </label>
          <label>Alasan <span>(opsional)</span>
            <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={160} placeholder="Contoh: sedang tidak di rumah" />
          </label>
          <div className="swap-form-actions">
            <button className="button primary mini" type="submit" disabled={!targetId || busy}>Kirim permintaan</button>
            <button className="button secondary mini" type="button" onClick={() => setSwapOpen(false)}>Batal</button>
          </div>
        </form>}
      </div>}
    </div>
    {admin && <div className="task-admin-controls"><button className="delete-task-button" title="Hapus tugas" aria-label={`Hapus tugas ${task.title}`} onClick={onDelete}><Icon name="trash" /></button><div className="assign-wrap"><button className="assign-button" onClick={() => setOpen(!open)}><Icon name="people" /> Atur <Icon name="chevron" /></button>{open && <div className="assign-popover"><b>Petugas tugas ini</b>{members.map((member) => <label key={member.id}><input type="checkbox" checked={task.assignments.includes(member.id)} onChange={(event) => onAssign(event.target.checked ? [...task.assignments, member.id] : task.assignments.filter((id) => id !== member.id))} />{member.name ?? member.email}</label>)}<button className="button primary mini" onClick={() => setOpen(false)}>Selesai</button></div>}</div></div>}
  </article>;
}

function Modal({ mode, close, run, groupId, inviteCode, cycleInterval }: { mode: "group" | "join" | "task" | "cycle"; close: () => void; run: (action: () => Promise<unknown>, success?: string) => void; groupId?: string; inviteCode?: string; cycleInterval?: "manual" | "daily" | "weekly" | "monthly" }) {
  const [name, setName] = useState(""); const [code, setCode] = useState(inviteCode?.toUpperCase() ?? ""); const [schedule, setSchedule] = useState(""); const [dueAt, setDueAt] = useState(""); const [cycle, setCycle] = useState<"manual" | "daily" | "weekly" | "monthly">(cycleInterval ?? "manual");
  const entranceRef = useAnimeEntrance<HTMLDivElement>(".modal-card", mode);
  const title = mode === "group" ? "Buat ruang piket" : mode === "join" ? "Gabung ruang" : mode === "cycle" ? "Atur siklus otomatis" : "Tambah tugas";
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === "group") run(() => createGroup(name), "Ruang piket berhasil dibuat!");
    else if (mode === "join") run(() => joinGroup(code), "Berhasil bergabung!");
    else if (mode === "cycle") {
      if (groupId) run(() => setCycleSchedule(groupId, cycle), "Jadwal siklus diperbarui!");
    } else if (groupId) run(() => addTask(groupId, { title: name, schedule, dueAt: dueAt ? new Date(dueAt).toISOString() : null }), "Tugas berhasil ditambahkan!");
  };
  return <div className="modal-backdrop" ref={entranceRef} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}><form className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title" onSubmit={submit}><button type="button" className="modal-close" onClick={close} aria-label="Tutup dialog">×</button><span className="eyebrow">PIKETKU</span><h2 id="modal-title">{title}</h2><p>{mode === "group" ? "Mulai ruang baru dan ajak teman berbagi tugas." : mode === "join" ? "Masukkan kode undangan dari koordinator grup." : mode === "cycle" ? "Pilih kapan siklus piket harus dimulai ulang otomatis." : "Tambahkan rutinitas kecil yang perlu dikerjakan."}</p>
    {mode === "join" ? <label className="field-label">Kode undangan<input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Contoh: 7KD2F8A1" required /></label> : mode === "cycle" ? <label className="field-label">Interval reset<select value={cycle} onChange={(e) => setCycle(e.target.value as typeof cycle)}><option value="manual">Manual</option><option value="daily">Setiap hari</option><option value="weekly">Setiap minggu</option><option value="monthly">Setiap bulan</option></select></label> : <><label className="field-label">{mode === "task" ? "Nama tugas" : "Nama grup"}<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={mode === "task" ? "Mis. Menyapu ruang tengah" : "Mis. Piket Rumah Melati"} required minLength={2} maxLength={100} /></label>{mode === "task" && <><label className="field-label">Hari / jadwal <select value={schedule} onChange={(e) => setSchedule(e.target.value)}><option value="">Tanpa jadwal khusus</option>{DAYS.slice(1).map((day) => <option key={day}>{day}</option>)}<option>Shift Pagi</option><option>Shift Sore</option></select></label><label className="field-label">Deadline <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} /></label></>}</>}
    <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Batal</button><button className="button primary" type="submit">{mode === "group" ? "Buat grup" : mode === "join" ? "Gabung grup" : mode === "cycle" ? "Simpan jadwal" : "Simpan tugas"}<Icon name="arrow" /></button></div></form></div>;
}

function Brand() { return <div className="brand-lockup"><BrandWordmark /></div>; }
function SidebarBrand() { return <div className="sidebar-brand"><BrandMark className="sidebar-brand-mark" /><span className="sidebar-brand-copy"><strong>piketku</strong><small>PIKET BARENG</small></span></div>; }
function Avatar({ user, small = false, overlap = false }: { user: { name?: string | null; image?: string | null }; small?: boolean; overlap?: boolean }) { const name = user.name ?? "A"; return user.image ? <img className={`avatar ${small ? "small" : ""} ${overlap ? "overlap" : ""}`} src={user.image} alt={name} referrerPolicy="no-referrer" /> : <span className={`avatar avatar-fallback ${small ? "small" : ""} ${overlap ? "overlap" : ""}`}>{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>; }
function Toast({ text, onClose }: { text: string; onClose: () => void }) { const entranceRef = useAnimeEntrance<HTMLButtonElement>(null, text); return <button className="toast" ref={entranceRef} onClick={onClose}><span>✳</span>{text}<b>×</b></button>; }
function Icon({ name }: { name: string }) { const paths: Record<string, React.ReactNode> = { plus: <path d="M12 5v14M5 12h14" />, link: <><path d="m10 13 4-4"/><path d="M8 16H6a4 4 0 0 1 0-8h4M16 8h2a4 4 0 1 1 0 8h-4"/></>, logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></>, check: <path d="m5 12 4 4L19 6"/>, sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>, people: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>, arrow: <><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></>, chevron: <path d="m6 9 6 6 6-6"/>, spark: <path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"/>, lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/></>, shuffle: <><path d="m18 14 4 4-4 4M18 2l4 4-4 4M2 18h2.5a6 6 0 0 0 4.24-1.76l6.52-6.48A6 6 0 0 1 19.5 8H22M2 6h2.5a6 6 0 0 1 4.24 1.76l1.26 1.25M14 14l1.5 1.5A6 6 0 0 0 19.5 18H22"/></>, reset: <><path d="M3 12a9 9 0 0 1 15.36-6.36L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-15.36 6.36L3 16"/><path d="M3 21v-5h5"/></>, trash: <><path d="M3 6h18"/><path d="M8 6V4h8v2m3 0-1 14H6L5 6"/><path d="M10 11v5m4-5v5"/></> }; return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.spark}</svg>; }
