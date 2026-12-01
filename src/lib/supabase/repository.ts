import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import {
  ActiveTimer,
  AlarmSound,
  createInitialData,
  Priority,
  SessionStatus,
  Settings,
  StudyData,
  StudySession,
  StudyTask,
  Subject,
  TaskStatus,
} from "@/lib/study";
import { isPriority, isSessionStatus, isTaskStatus } from "@/lib/repository";
import type { Database } from "./database.types";

type SubjectRow = Database["public"]["Tables"]["subjects"]["Row"];
type TaskRow = Database["public"]["Tables"]["tasks"]["Row"];
type SessionRow = Database["public"]["Tables"]["study_sessions"]["Row"];
type SettingsRow = Database["public"]["Tables"]["user_settings"]["Row"];

export type RepositoryLoad = {
  data: StudyData;
};

async function fetchAllPages<T>(
  readPage: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
): Promise<T[]> {
  const pageSize = 500;
  const rows: T[] = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await readPage(start, start + pageSize - 1);
    assertNoError(error);
    if (!data) throw new Error("Supabase returned incomplete study data.");
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

async function writeInBatches<T>(
  rows: T[],
  writeBatch: (batch: T[]) => PromiseLike<{ error: PostgrestError | null }>,
): Promise<void> {
  const batchSize = 500;
  for (let start = 0; start < rows.length; start += batchSize) {
    const { error } = await writeBatch(rows.slice(start, start + batchSize));
    assertNoError(error);
  }
}

function assertNoError(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

function mapSettings(row: SettingsRow | null, fullName: string): Settings {
  if (!row) return { ...createInitialData().settings, studentName: fullName };
  if (
    !["Chime", "Bell", "Soft"].includes(row.alarm_sound) ||
    (row.theme !== "Light" && row.theme !== "Dark")
  ) {
    throw new Error("Supabase contains unsupported user settings.");
  }
  return {
    studentName: row.student_name,
    dailyGoalMinutes: row.daily_goal_minutes,
    weeklyGoalMinutes: row.weekly_goal_minutes,
    defaultTimerMinutes: row.default_timer_minutes,
    timerPresets: row.timer_presets,
    alarmEnabled: row.alarm_enabled,
    alarmVolume: row.alarm_volume,
    alarmSound: row.alarm_sound as AlarmSound,
    notificationEnabled: row.notification_enabled,
    theme: row.theme,
  };
}

function mapSubject(row: SubjectRow): Subject {
  return {
    id: row.id,
    legacyId: row.legacy_id,
    name: row.name,
    color: row.color,
    dailyGoalMinutes: row.daily_goal_minutes,
    weeklyGoalMinutes: row.weekly_goal_minutes,
    createdAt: row.created_at,
  };
}

function mapTask(row: TaskRow): StudyTask {
  if (!isPriority(row.priority) || !isTaskStatus(row.status)) {
    throw new Error("Supabase contains a task with an unsupported priority or status.");
  }
  return {
    id: row.id,
    legacyId: row.legacy_id,
    subjectId: row.subject_id,
    title: row.title,
    description: row.description,
    studyDate: row.study_date,
    estimatedMinutes: row.estimated_minutes,
    priority: row.priority as Priority,
    status: row.status as TaskStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSession(row: SessionRow): StudySession {
  if (!isSessionStatus(row.status)) {
    throw new Error("Supabase contains a study session with an unsupported status.");
  }
  return {
    id: row.id,
    legacyId: row.legacy_id,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    taskId: row.task_id,
    taskTitle: row.task_title,
    topic: row.topic,
    plannedMinutes: row.planned_minutes,
    actualSeconds: row.actual_seconds,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    status: row.status as SessionStatus,
    createdAt: row.created_at,
  };
}

function mapActiveTimer(row: SessionRow | undefined): ActiveTimer | null {
  if (!row || (row.status !== "Active" && row.status !== "Paused")) return null;
  return {
    sessionId: row.id,
    subjectId: row.subject_id,
    taskId: row.task_id,
    topic: row.topic,
    plannedMinutes: row.planned_minutes,
    startedAt: row.started_at,
    accumulatedSeconds: row.accumulated_seconds,
    runningSince: row.running_since ? Date.parse(row.running_since) : null,
  };
}

function currentSessionRow(
  userId: string,
  session: StudySession,
  timer: ActiveTimer | null,
): Database["public"]["Tables"]["study_sessions"]["Insert"] {
  const isActive = timer?.sessionId === session.id;
  return {
    id: session.id,
    user_id: userId,
    legacy_id: session.legacyId ?? null,
    subject_id: session.subjectId,
    subject_name: session.subjectName,
    task_id: session.taskId,
    task_title: session.taskTitle ?? null,
    topic: session.topic,
    planned_minutes: session.plannedMinutes,
    actual_seconds: session.actualSeconds,
    started_at: session.startedAt,
    ended_at: session.endedAt,
    status: session.status,
    accumulated_seconds: isActive ? Math.floor(timer.accumulatedSeconds) : session.actualSeconds,
    running_since: isActive && timer.runningSince !== null ? new Date(timer.runningSince).toISOString() : null,
    created_at: session.createdAt,
  };
}

export class SupabaseStudyRepository {
  private knownIds: { subjects: Set<string>; tasks: Set<string>; sessions: Set<string> } | null = null;
  private saveQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly client: SupabaseClient<Database>,
    private readonly userId: string,
  ) {}

  async load(): Promise<RepositoryLoad> {
    const [profileResult, settingsResult, subjectsResult, tasksResult, sessionsResult] = await Promise.all([
      this.client.from("profiles").select("full_name").eq("id", this.userId).maybeSingle(),
      this.client.from("user_settings").select("*").eq("user_id", this.userId).maybeSingle(),
      fetchAllPages((start, end) => this.client.from("subjects").select("*").eq("user_id", this.userId).order("created_at").order("id").range(start, end)),
      fetchAllPages((start, end) => this.client.from("tasks").select("*").eq("user_id", this.userId).order("created_at", { ascending: false }).order("id").range(start, end)),
      fetchAllPages((start, end) => this.client.from("study_sessions").select("*").eq("user_id", this.userId).order("started_at", { ascending: false }).order("id").range(start, end)),
    ]);

    assertNoError(profileResult.error);
    assertNoError(settingsResult.error);

    const subjectRows = subjectsResult;
    const taskRows = tasksResult;
    const sessionRows = sessionsResult;
    const subjects = subjectRows.map(mapSubject);
    const tasks = taskRows.map(mapTask);
    const sessions = sessionRows.map(mapSession);
    const activeRow = sessionRows.find((row) => row.status === "Active" || row.status === "Paused");
    const settings = mapSettings(settingsResult.data, profileResult.data?.full_name ?? "");

    this.knownIds = {
      subjects: new Set(subjectRows.map((row) => row.id)),
      tasks: new Set(taskRows.map((row) => row.id)),
      sessions: new Set(sessionRows.map((row) => row.id)),
    };

    return {
      data: { subjects, tasks, sessions, settings, activeTimer: mapActiveTimer(activeRow) },
    };
  }

  save(data: StudyData): Promise<void> {
    const operation = this.saveQueue.then(() => this.persist(data));
    this.saveQueue = operation.catch(() => undefined);
    return operation;
  }

  private async persist(data: StudyData): Promise<void> {
    if (!this.knownIds) throw new Error("Load your Supabase study data before saving changes.");

    const { error: profileError } = await this.client
      .from("profiles")
      .update({ full_name: data.settings.studentName })
      .eq("id", this.userId)
      .select("id")
      .single();
    assertNoError(profileError);

    const { error: settingsError } = await this.client.from("user_settings").upsert({
      user_id: this.userId,
      student_name: data.settings.studentName,
      daily_goal_minutes: data.settings.dailyGoalMinutes,
      weekly_goal_minutes: data.settings.weeklyGoalMinutes,
      default_timer_minutes: data.settings.defaultTimerMinutes,
      timer_presets: data.settings.timerPresets,
      alarm_enabled: data.settings.alarmEnabled,
      alarm_volume: data.settings.alarmVolume,
      alarm_sound: data.settings.alarmSound,
      notification_enabled: data.settings.notificationEnabled,
      theme: data.settings.theme,
    }, { onConflict: "user_id" });
    assertNoError(settingsError);

    const subjectRows: Database["public"]["Tables"]["subjects"]["Insert"][] = data.subjects.map((subject) => ({
      id: subject.id,
      user_id: this.userId,
      legacy_id: subject.legacyId ?? null,
      name: subject.name,
      color: subject.color,
      daily_goal_minutes: subject.dailyGoalMinutes,
      weekly_goal_minutes: subject.weeklyGoalMinutes,
      created_at: subject.createdAt,
    }));
    await writeInBatches(subjectRows, (batch) => this.client.from("subjects").upsert(batch, { onConflict: "id" }));

    const taskRows: Database["public"]["Tables"]["tasks"]["Insert"][] = data.tasks.map((task) => ({
      id: task.id,
      user_id: this.userId,
      legacy_id: task.legacyId ?? null,
      subject_id: task.subjectId,
      title: task.title,
      description: task.description,
      study_date: task.studyDate,
      estimated_minutes: task.estimatedMinutes,
      priority: task.priority,
      status: task.status,
      created_at: task.createdAt,
      updated_at: task.updatedAt,
    }));
    await writeInBatches(taskRows, (batch) => this.client.from("tasks").upsert(batch, { onConflict: "id" }));

    const sessionRows = data.sessions.map((session) => currentSessionRow(this.userId, session, data.activeTimer));
    await writeInBatches(sessionRows, (batch) => this.client.from("study_sessions").upsert(batch, { onConflict: "id" }));

    const nextIds = {
      subjects: new Set(data.subjects.map((item) => item.id)),
      tasks: new Set(data.tasks.map((item) => item.id)),
      sessions: new Set(data.sessions.map((item) => item.id)),
    };

    await this.deleteMissing("study_sessions", this.knownIds.sessions, nextIds.sessions);
    await this.deleteMissing("tasks", this.knownIds.tasks, nextIds.tasks);
    await this.deleteMissing("subjects", this.knownIds.subjects, nextIds.subjects);
    this.knownIds = nextIds;
  }

  private async deleteMissing(
    table: "study_sessions" | "tasks" | "subjects",
    previousIds: Set<string>,
    nextIds: Set<string>,
  ): Promise<void> {
    const removedIds = Array.from(previousIds).filter((id) => !nextIds.has(id));
    if (!removedIds.length) return;
    const { error } = await this.client.from(table).delete().eq("user_id", this.userId).in("id", removedIds);
    assertNoError(error);
  }
}
