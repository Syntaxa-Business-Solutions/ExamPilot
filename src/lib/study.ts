export type Priority = "Low" | "Medium" | "High";
export type TaskStatus = "Pending" | "In Progress" | "Completed";
export type SessionStatus = "Active" | "Paused" | "Completed" | "Cancelled";
export type Section = "Dashboard" | "My Subjects" | "Study Tasks" | "Focus Timer" | "Study History" | "Analytics" | "Settings";
export type AlarmSound = "Chime" | "Bell" | "Soft";

export type Subject = {
  id: string;
  legacyId?: string | null;
  name: string;
  color: string;
  dailyGoalMinutes: number;
  weeklyGoalMinutes: number;
  createdAt: string;
};

export type StudyTask = {
  id: string;
  legacyId?: string | null;
  subjectId: string;
  title: string;
  description: string;
  studyDate: string;
  estimatedMinutes: number;
  priority: Priority;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
};

export type StudySession = {
  id: string;
  legacyId?: string | null;
  subjectId: string | null;
  subjectName: string;
  taskId: string | null;
  taskTitle?: string | null;
  topic: string;
  plannedMinutes: number;
  actualSeconds: number;
  startedAt: string;
  endedAt: string | null;
  status: SessionStatus;
  createdAt: string;
};

export type ActiveTimer = {
  sessionId: string;
  subjectId: string | null;
  taskId: string | null;
  topic: string;
  plannedMinutes: number;
  startedAt: string;
  accumulatedSeconds: number;
  runningSince: number | null;
};

export type Settings = {
  studentName: string;
  dailyGoalMinutes: number;
  weeklyGoalMinutes: number;
  defaultTimerMinutes: number;
  timerPresets: number[];
  alarmEnabled: boolean;
  alarmVolume: number;
  alarmSound: AlarmSound;
  notificationEnabled: boolean;
  theme: "Light" | "Dark";
};

export type StudyData = {
  subjects: Subject[];
  tasks: StudyTask[];
  sessions: StudySession[];
  settings: Settings;
  activeTimer: ActiveTimer | null;
};

export const STORAGE_KEY = "exampilot-data-v1";
export const SUBJECT_COLORS = ["#6c63ff", "#24a89a", "#f0a44b", "#e77991", "#5794dc", "#8b68c9", "#48a77d"];

export const DEFAULT_SETTINGS: Settings = {
  studentName: "",
  dailyGoalMinutes: 300,
  weeklyGoalMinutes: 2100,
  defaultTimerMinutes: 50,
  timerPresets: [25, 45, 50, 60],
  alarmEnabled: true,
  alarmVolume: 75,
  alarmSound: "Chime",
  notificationEnabled: false,
  theme: "Light",
};

export function createInitialData(): StudyData {
  return {
    subjects: [],
    tasks: [],
    sessions: [],
    settings: { ...DEFAULT_SETTINGS, timerPresets: [...DEFAULT_SETTINGS.timerPresets] },
    activeTimer: null,
  };
}

export function getColomboDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function getColomboParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Colombo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

export function dateOffset(dayOffset: number, from = new Date()): string {
  const parts = getColomboParts(from);
  const day = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + dayOffset, 12));
  return getColomboDate(day);
}

export function getCurrentWeekDates(from = new Date()): string[] {
  const weekday = getColomboParts(from).weekday ?? "Mon";
  const mondayIndex = ({ Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 } as Record<string, number>)[weekday] ?? 0;
  return Array.from({ length: 7 }, (_, index) => dateOffset(index - mondayIndex, from));
}

export function formatDuration(seconds: number): string {
  const safeSeconds = Math.max(0, seconds);
  if (safeSeconds > 0 && safeSeconds < 60) return "<1 min";
  const totalMinutes = Math.floor(safeSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes} min`;
  if (!minutes) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  return `${Math.floor(safe / 60).toString().padStart(2, "0")}:${Math.floor(safe % 60).toString().padStart(2, "0")}`;
}

export function sessionElapsed(timer: ActiveTimer, now = Date.now()): number {
  const runningSeconds = timer.runningSince === null ? 0 : Math.max(0, (now - timer.runningSince) / 1000);
  return Math.min(timer.plannedMinutes * 60, timer.accumulatedSeconds + runningSeconds);
}

export function subjectFor(subjects: Subject[], id: string | null): Subject | undefined {
  return id ? subjects.find((subject) => subject.id === id) : undefined;
}

export function getCompletedSessions(sessions: StudySession[]): StudySession[] {
  return sessions.filter((session) => session.status === "Completed");
}

export function getStudySecondsOnDate(sessions: StudySession[], date: string): number {
  return getCompletedSessions(sessions)
    .filter((session) => getColomboDate(new Date(session.startedAt)) === date)
    .reduce((total, session) => total + session.actualSeconds, 0);
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  return new Intl.DateTimeFormat("en", { ...options, timeZone: "Asia/Colombo" }).format(new Date(date));
}
