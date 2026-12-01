"use client";

import {
  Activity, AlarmClock, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, BookOpen, CalendarDays, Check,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, Flame, Focus, GraduationCap,
  LayoutDashboard, ListChecks, Maximize2, Menu, Minimize2, MoreHorizontal, Moon, Pause, Play, Plus, Search, Settings2, Sparkles,
  Sun, Target, Timer, Trash2, TrendingUp, X,
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import {
  ActiveTimer, AlarmSound, createInitialData, dateOffset, formatClock, formatDate, formatDuration, getCurrentWeekDates,
  getColomboDate, getColomboParts, getCompletedSessions, getStudySecondsOnDate, Section, sessionElapsed,
  Settings as StudySettings, StudyData, StudySession, StudyTask, subjectFor, SUBJECT_COLORS, Subject,
  TaskStatus,
} from "@/lib/study";
import { AuthPanel, SupabaseSetupRequired } from "./auth-panel";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";
import { SupabaseStudyRepository } from "@/lib/supabase/repository";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";

const navigation: { name: Section; icon: typeof LayoutDashboard }[] = [
  { name: "Dashboard", icon: LayoutDashboard },
  { name: "My Subjects", icon: BookOpen },
  { name: "Study Tasks", icon: ListChecks },
  { name: "Focus Timer", icon: Timer },
  { name: "Study History", icon: CalendarDays },
  { name: "Analytics", icon: TrendingUp },
  { name: "Settings", icon: Settings2 },
];

type Modal = "subject" | "task" | null;
type DateFilter = "Today" | "Yesterday" | "Last 7 Days" | "Last 30 Days" | "All time" | "Custom date range";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "S";
}

function greeting() {
  const hour = Number(getColomboParts().hour ?? new Intl.DateTimeFormat("en", { hour: "2-digit", hour12: false, timeZone: "Asia/Colombo" }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function EmptyState({ icon: Icon, title, copy, action }: { icon: typeof BookOpen; title: string; copy: string; action?: React.ReactNode }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={20} /></span><strong>{title}</strong><p>{copy}</p>{action}</div>;
}

function StatCard({ label, value, format, note, icon: Icon, tone = "purple", progress }: { label: string; value: number; format: (value: number) => string; note: string; icon: typeof Clock3; tone?: string; progress?: number }) {
  const reduceMotion = useReducedMotion();
  const count = useMotionValue(0);
  const spring = useSpring(count, { stiffness: 78, damping: 22, mass: 0.6 });
  const display = useTransform(spring, (latest) => format(Math.round(latest)));
  useEffect(() => { if (reduceMotion) count.jump(value); else count.set(value); }, [count, reduceMotion, value]);
  return <motion.article className="stat-card" variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 170, damping: 23 } } }} whileHover={reduceMotion ? undefined : { y: -3 }} transition={{ type: "spring", stiffness: 320, damping: 25 }}>
    <div className={`stat-icon ${tone}`}><Icon size={19} /></div><p>{label}</p><motion.strong>{display}</motion.strong><span>{note}</span>
    {progress !== undefined && <div className="stat-mini-track"><motion.span initial={reduceMotion ? false : { width: 0 }} animate={{ width: `${Math.min(100, Math.max(0, progress))}%` }} transition={{ duration: reduceMotion ? 0 : 0.8, ease: "easeOut" }} /></div>}
  </motion.article>;
}

export default function Home() {
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState<StudyData>(createInitialData);
  const [supabase, setSupabase] = useState<SupabaseClient<Database> | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [saveRevision, setSaveRevision] = useState(0);
  const [loadRevision, setLoadRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<Section>("Dashboard");
  const [modal, setModal] = useState<Modal>(null);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [taskFilter, setTaskFilter] = useState("All tasks");
  const [historyFilter, setHistoryFilter] = useState<DateFilter>("Last 7 Days");
  const [historySubject, setHistorySubject] = useState("All subjects");
  const [search, setSearch] = useState("");
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [focusOpen, setFocusOpen] = useState(false);
  const [completedSession, setCompletedSession] = useState<StudySession | null>(null);
  const [alarmPlaying, setAlarmPlaying] = useState(false);
  const [snoozed, setSnoozed] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const audioRef = useRef<AudioContext | null>(null);
  const audioIntervalRef = useRef<number | null>(null);
  const snoozeTimeoutRef = useRef<number | null>(null);
  const oscillatorsRef = useRef<Set<OscillatorNode>>(new Set());
  const completionLock = useRef<string | null>(null);
  const sessionUserIdRef = useRef<string | null>(null);
  const saveSequence = useRef(0);
  const sessionUserId = session?.user.id;
  const repository = useMemo(
    () => supabase && sessionUserId ? new SupabaseStudyRepository(supabase, sessionUserId) : null,
    [sessionUserId, supabase],
  );
  const loaded = Boolean(session && loadedUserId === session.user.id);

  useEffect(() => {
    let active = true;
    if (!getSupabasePublicConfig()) return () => { active = false; };

    const client = getSupabaseBrowserClient();
    if (!client) {
      void Promise.resolve().then(() => {
        if (!active) return;
        setAuthError("Supabase could not be initialized. Check the public environment variables.");
        setAuthReady(true);
      });
      return () => { active = false; };
    }
    void Promise.resolve().then(() => {
      if (active) setSupabase(client);
    });

    const { data: authListener } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      const nextUserId = nextSession?.user.id ?? null;
      if (sessionUserIdRef.current !== nextUserId) {
        sessionUserIdRef.current = nextUserId;
        setLoadedUserId(null);
        setCloudError(null);
        if (!nextSession) {
          setSection("Dashboard");
          setFocusOpen(false);
          setCompletedSession(null);
          stopAlarm();
        }
      }
      setSession(nextSession);
    });
    void client.auth.getSession().then(({ data: result, error }) => {
      if (!active) return;
      if (error) setAuthError(error.message);
      else {
        sessionUserIdRef.current = result.session?.user.id ?? null;
        setSession(result.session);
      }
      setAuthReady(true);
    }).catch((error: unknown) => {
      if (!active) return;
      setAuthError(error instanceof Error ? error.message : "Could not read the Supabase session.");
      setAuthReady(true);
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!repository || !session) {
      return;
    }

    let active = true;
    void repository.load().then((result) => {
      if (!active) return;
      setData(result.data);
      setLoadedUserId(session.user.id);
      setCloudError(null);
    }).catch((error: unknown) => {
      if (active) setCloudError(error instanceof Error ? error.message : "Could not load your Supabase study data.");
    });

    return () => { active = false; };
  }, [loadRevision, repository, session]);

  useEffect(() => {
    if (!repository || !session || !loaded || loadedUserId !== session.user.id) return;
    const revision = ++saveSequence.current;
    void Promise.resolve().then(async () => {
      if (revision !== saveSequence.current) return;
      setSaving(true);
      try {
        await repository.save(data);
        if (revision !== saveSequence.current) return;
        setSaving(false);
        setCloudError(null);
      } catch (error) {
        if (revision !== saveSequence.current) return;
        setSaving(false);
        setCloudError(error instanceof Error ? error.message : "Could not save your changes to Supabase.");
      }
    });
  }, [data, loaded, loadedUserId, repository, saveRevision, session]);

  function signOut() {
    if (!supabase) return;
    setAuthError(null);
    void supabase.auth.signOut().then(({ error }) => {
      if (error) setAuthError(error.message);
    }).catch((error: unknown) => {
      setAuthError(error instanceof Error ? error.message : "Could not sign out.");
    });
  }

  const activeTimer = loaded ? data.activeTimer : null;
  const updateData = useCallback((updater: (current: StudyData) => StudyData) => {
    setData((current) => current ? updater(current) : current);
  }, []);

  const startAlarm = useCallback((fromSnooze = false) => {
    if (audioIntervalRef.current !== null) window.clearInterval(audioIntervalRef.current);
    for (const oscillator of oscillatorsRef.current) {
      try { oscillator.stop(); } catch { /* Oscillator may already have stopped. */ }
    }
    if (!fromSnooze && snoozeTimeoutRef.current !== null) {
      window.clearTimeout(snoozeTimeoutRef.current);
      snoozeTimeoutRef.current = null;
      setSnoozed(false);
    }
    setAlarmPlaying(true);
    const soundPatterns: Record<AlarmSound, number[]> = {
      Chime: [659, 784, 988],
      Bell: [784, 988, 784],
      Soft: [523, 659, 784],
    };
    const frequencies = soundPatterns[data.settings.alarmSound] ?? soundPatterns.Chime;
    const volume = Math.max(0, Math.min(100, data.settings.alarmVolume)) / 100;
    const playPattern = () => {
      try {
        const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextConstructor) return;
        audioRef.current ??= new AudioContextConstructor();
        const context = audioRef.current;
        if (context.state === "suspended") void context.resume();
        if (volume === 0) return;
        frequencies.forEach((frequency, index) => {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const startsAt = context.currentTime + index * 0.18;
          const peak = Math.max(0.0001, volume * 0.38);
          oscillator.type = "sine";
          oscillator.frequency.setValueAtTime(frequency, startsAt);
          gain.gain.setValueAtTime(0.0001, startsAt);
          gain.gain.exponentialRampToValueAtTime(peak, startsAt + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, startsAt + 0.2);
          oscillator.connect(gain);
          gain.connect(context.destination);
          oscillator.onended = () => {
            oscillatorsRef.current.delete(oscillator);
            oscillator.disconnect();
            gain.disconnect();
          };
          oscillatorsRef.current.add(oscillator);
          oscillator.start(startsAt);
          oscillator.stop(startsAt + 0.21);
        });
      } catch (error) {
        console.error("Could not play the focus alarm", error);
      }
    };
    playPattern();
    audioIntervalRef.current = window.setInterval(playPattern, 1450);
  }, [data.settings.alarmSound, data.settings.alarmVolume]);

  const finishSession = useCallback((timer: ActiveTimer, completed: boolean) => {
    if (completionLock.current === timer.sessionId) return;
    completionLock.current = timer.sessionId;
    const now = Date.now();
    const actualSeconds = Math.max(0, Math.floor(sessionElapsed(timer, now)));
    const session: StudySession = {
      id: timer.sessionId,
      subjectId: timer.subjectId,
      subjectName: data?.sessions.find((item) => item.id === timer.sessionId)?.subjectName ??
        data?.subjects.find((subject) => subject.id === timer.subjectId)?.name ?? "Removed subject",
      taskId: timer.taskId,
      taskTitle: data?.sessions.find((item) => item.id === timer.sessionId)?.taskTitle ??
        (timer.taskId ? data?.tasks.find((task) => task.id === timer.taskId)?.title ?? null : null),
      topic: timer.topic,
      plannedMinutes: timer.plannedMinutes,
      actualSeconds,
      startedAt: timer.startedAt,
      endedAt: new Date(now).toISOString(),
      status: completed ? "Completed" : "Cancelled",
      createdAt: timer.startedAt,
    };
    updateData((current) => ({
      ...current,
      activeTimer: null,
      sessions: current.sessions.some((item) => item.id === session.id)
        ? current.sessions.map((item) => item.id === session.id ? session : item)
        : [...current.sessions, session],
      tasks: completed && timer.taskId
        ? current.tasks.map((task) => task.id === timer.taskId ? { ...task, status: "Completed", updatedAt: new Date(now).toISOString() } : task)
        : current.tasks,
    }));
    setFocusOpen(false);
    if (completed) {
      setCompletedSession(session);
      if (data?.settings.notificationEnabled && "Notification" in window && Notification.permission === "granted") {
        new Notification("Study session complete", { body: `Great work — ${timer.topic} is finished.` });
      }
      if (data?.settings.alarmEnabled) startAlarm();
    }
  }, [data.settings.alarmEnabled, data.settings.notificationEnabled, data.sessions, data.subjects, data.tasks, startAlarm, updateData]);

  useEffect(() => {
    if (!activeTimer) return;
    const updateClock = () => {
      const elapsed = sessionElapsed(activeTimer);
      const remaining = Math.max(0, activeTimer.plannedMinutes * 60 - elapsed);
      setTimerSeconds(remaining);
      if (remaining <= 0) finishSession(activeTimer, true);
    };
    updateClock();
    const interval = window.setInterval(updateClock, 250);
    return () => window.clearInterval(interval);
  }, [activeTimer, finishSession]);

  useEffect(() => {
    if (!data) return;
    document.documentElement.dataset.theme = data.settings.theme.toLowerCase();
  }, [data]);

  useEffect(() => () => {
    if (audioIntervalRef.current !== null) window.clearInterval(audioIntervalRef.current);
    if (snoozeTimeoutRef.current !== null) window.clearTimeout(snoozeTimeoutRef.current);
    for (const oscillator of oscillatorsRef.current) {
      try { oscillator.stop(); } catch { /* Oscillator may already have stopped. */ }
    }
    void audioRef.current?.close();
  }, []);

  function stopAlarm() {
    if (audioIntervalRef.current !== null) window.clearInterval(audioIntervalRef.current);
    audioIntervalRef.current = null;
    if (snoozeTimeoutRef.current !== null) window.clearTimeout(snoozeTimeoutRef.current);
    snoozeTimeoutRef.current = null;
    for (const oscillator of oscillatorsRef.current) {
      try { oscillator.stop(); } catch { /* Oscillator may already have stopped. */ }
    }
    oscillatorsRef.current.clear();
    setAlarmPlaying(false);
    setSnoozed(false);
  }

  function snoozeAlarm() {
    stopAlarm();
    setSnoozed(true);
    snoozeTimeoutRef.current = window.setTimeout(() => {
      snoozeTimeoutRef.current = null;
      setSnoozed(false);
      startAlarm(true);
    }, 5 * 60 * 1000);
  }

  function beginSession(subjectId: string, taskId: string | null, topic: string, minutes: number) {
    if (!data || activeTimer || !subjectFor(data.subjects, subjectId)) return;
    stopAlarm();
    try {
      const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextConstructor) {
        audioRef.current ??= new AudioContextConstructor();
        if (audioRef.current.state === "suspended") void audioRef.current.resume();
      }
    } catch (error) {
      console.error("Could not initialize focus audio", error);
    }
    completionLock.current = null;
    const now = new Date();
    const timer: ActiveTimer = {
      sessionId: crypto.randomUUID(), subjectId, taskId, topic: topic.trim() || "Independent study",
      plannedMinutes: Math.max(1, Math.min(600, Math.floor(minutes))), startedAt: now.toISOString(), accumulatedSeconds: 0, runningSince: now.getTime(),
    };
    updateData((current) => ({
      ...current,
      activeTimer: timer,
      sessions: [...current.sessions, {
        id: timer.sessionId, subjectId, subjectName: subjectFor(current.subjects, subjectId)?.name ?? "Subject",
        taskId, taskTitle: taskId ? current.tasks.find((task) => task.id === taskId)?.title ?? null : null,
        topic: timer.topic, plannedMinutes: timer.plannedMinutes, actualSeconds: 0,
        startedAt: timer.startedAt, endedAt: null, status: "Active", createdAt: timer.startedAt,
      }],
    }));
    setCompletedSession(null);
    setFocusOpen(true);
    setSection("Focus Timer");
  }

  function pauseTimer() {
    if (!activeTimer) return;
    const now = Date.now();
    const paused: ActiveTimer = {
      ...activeTimer,
      accumulatedSeconds: Math.floor(Math.min(activeTimer.plannedMinutes * 60, sessionElapsed(activeTimer, now))),
      runningSince: null,
    };
    updateData((current) => ({
      ...current, activeTimer: paused,
      sessions: current.sessions.map((item) => item.id === paused.sessionId ? { ...item, actualSeconds: paused.accumulatedSeconds, status: "Paused" } : item),
    }));
  }

  function resumeTimer() {
    if (!activeTimer || activeTimer.runningSince !== null) return;
    const resumed = { ...activeTimer, runningSince: Date.now() };
    updateData((current) => ({
      ...current, activeTimer: resumed,
      sessions: current.sessions.map((item) => item.id === resumed.sessionId ? { ...item, status: "Active" } : item),
    }));
  }

  function changeSection(next: Section) {
    setSection(next);
    setMobileMenu(false);
    setFocusOpen(false);
    if (next === "Focus Timer" && activeTimer) setFocusOpen(true);
  }

  const sessions = getCompletedSessions(data.sessions);
  const today = getColomboDate();
  const todaysSeconds = getStudySecondsOnDate(data.sessions, today);
  const weeklySeconds = getCurrentWeekDates().reduce((sum, date) => sum + getStudySecondsOnDate(data.sessions, date), 0);
  const completedTasks = data.tasks.filter((task) => task.status === "Completed").length;
  const dailyProgress = Math.min(100, (todaysSeconds / (data.settings.dailyGoalMinutes * 60 || 1)) * 100);
  const dateLabel = new Intl.DateTimeFormat("en-LK", { weekday: "long", month: "long", day: "numeric", timeZone: "Asia/Colombo" }).format(new Date());
  const activeSession = activeTimer ? data.sessions.find((session) => session.id === activeTimer.sessionId) : undefined;

  function openTaskForm(task?: StudyTask) {
    setEditingTask(task ?? null);
    setModal("task");
  }

  function openSubjectForm(subject?: Subject) {
    setEditingSubject(subject ?? null);
    setModal("subject");
  }

  function onTaskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const subjectId = String(form.get("subjectId") ?? "");
    if (!title || !subjectId) return;
    const now = new Date().toISOString();
    const task: StudyTask = {
      id: editingTask?.id ?? crypto.randomUUID(), subjectId, title,
      description: String(form.get("description") ?? "").trim(),
      studyDate: String(form.get("studyDate") ?? today),
      estimatedMinutes: Math.max(1, Math.floor(Number(form.get("estimatedMinutes") ?? 45))),
      priority: String(form.get("priority") ?? "Medium") as StudyTask["priority"],
      status: String(form.get("status") ?? "Pending") as TaskStatus,
      createdAt: editingTask?.createdAt ?? now, updatedAt: now,
    };
    updateData((current) => ({
      ...current,
      tasks: editingTask ? current.tasks.map((item) => item.id === task.id ? task : item) : [task, ...current.tasks],
    }));
    setModal(null);
  }

  function onSubjectSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) return;
    const subject: Subject = {
      id: editingSubject?.id ?? crypto.randomUUID(), name,
      color: String(form.get("color") ?? SUBJECT_COLORS[0]),
      dailyGoalMinutes: Math.max(0, Math.floor(Number(form.get("dailyGoalMinutes") ?? 60))),
      weeklyGoalMinutes: Math.max(0, Math.floor(Number(form.get("weeklyGoalMinutes") ?? 420))),
      createdAt: editingSubject?.createdAt ?? new Date().toISOString(),
    };
    updateData((current) => ({
      ...current,
      subjects: editingSubject ? current.subjects.map((item) => item.id === subject.id ? subject : item) : [...current.subjects, subject],
    }));
    setModal(null);
  }

  function setTaskStatus(task: StudyTask, status: TaskStatus) {
    updateData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => item.id === task.id ? { ...item, status, updatedAt: new Date().toISOString() } : item),
    }));
  }

  function deleteTask(task: StudyTask) {
    if (!window.confirm(`Delete “${task.title}”? Past study sessions will remain in your history.`)) return;
    updateData((current) => ({
      ...current,
      tasks: current.tasks.filter((item) => item.id !== task.id),
      sessions: current.sessions.map((session) => session.taskId === task.id
        ? { ...session, taskId: null, taskTitle: session.taskTitle ?? task.title }
        : session),
      activeTimer: current.activeTimer?.taskId === task.id
        ? { ...current.activeTimer, taskId: null }
        : current.activeTimer,
    }));
  }

  function deleteSubject(subject: Subject) {
    if (!window.confirm(`Remove ${subject.name}? Historical study sessions will be preserved.`)) return;
    updateData((current) => ({
      ...current,
      subjects: current.subjects.filter((item) => item.id !== subject.id),
      tasks: current.tasks.filter((task) => task.subjectId !== subject.id),
      sessions: current.sessions.map((session) => session.subjectId === subject.id
        ? { ...session, subjectId: null }
        : session),
      activeTimer: current.activeTimer?.subjectId === subject.id
        ? { ...current.activeTimer, subjectId: null, taskId: null }
        : current.activeTimer,
    }));
  }

  function startTask(task: StudyTask) {
    if (!data) return;
    beginSession(task.subjectId, task.id, task.title, task.estimatedMinutes || data.settings.defaultTimerMinutes);
  }

  function settingChange<K extends keyof StudySettings>(key: K, value: StudySettings[K]) {
    if (key === "defaultTimerMinutes") value = Math.max(1, Math.min(600, Math.floor(Number(value)))) as StudySettings[K];
    if (key === "dailyGoalMinutes" || key === "weeklyGoalMinutes") {
      value = Math.max(0, Math.floor(Number(value))) as StudySettings[K];
    }
    updateData((current) => ({ ...current, settings: { ...current.settings, [key]: value } }));
  }

  if (!getSupabasePublicConfig()) return <SupabaseSetupRequired />;
  if (!authReady) return <div className="app-loading"><span className="brand-mark"><GraduationCap size={21} /></span><span>Connecting securely…</span></div>;
  if (!supabase) return <SupabaseSetupRequired />;
  if (!session) return <AuthPanel client={supabase} notice={authNotice} externalError={authError} onNotice={setAuthNotice} />;
  if (!loaded) {
    if (cloudError) {
      return <main className="connection-screen"><section className="connection-card">
        <span className="eyebrow">CLOUD CONNECTION</span>
        <h1>Could not load your study space</h1>
        <p className="connection-error" role="alert">{cloudError}</p>
        <button className="button button-primary connection-submit" onClick={() => { setCloudError(null); setLoadRevision((revision) => revision + 1); }}>Retry connection</button>
        <button className="connection-link" onClick={signOut}>Sign out</button>
      </section></main>;
    }
    return <div className="app-loading"><span className="brand-mark"><GraduationCap size={21} /></span><span>Loading your cloud study space…</span></div>;
  }

  const navContent = (
    <>
      <a className="brand" href="#" onClick={(event) => { event.preventDefault(); changeSection("Dashboard"); }}>
        <span className="brand-mark"><GraduationCap size={21} strokeWidth={2.2} /></span>
        <span><strong>exam<span>pilot</span></strong><small>Study with purpose</small></span>
      </a>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="side-nav">
        {navigation.map(({ name, icon: Icon }) => (
          <motion.button key={name} onClick={() => changeSection(name)} className={`nav-item ${section === name ? "selected" : ""}`} whileHover={reduceMotion ? undefined : { x: 3 }} whileTap={reduceMotion ? undefined : { scale: 0.985 }}>
            <Icon size={18} strokeWidth={1.9} /><span>{name}</span>
            {name === "Focus Timer" && activeTimer && <i className="live-dot" />}
          </motion.button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-tip"><span><Sparkles size={15} /></span><strong>Small steps add up.</strong><p>Consistency is your superpower. Keep showing up.</p></div>
        <button className="profile-button" onClick={() => changeSection("Settings")}><span className="avatar">{initials(data.settings.studentName || "Student")}</span><span className="profile-text"><strong>{data.settings.studentName || "Student"}</strong><small>A/L student</small></span><MoreHorizontal size={19} /></button>
      </div>
    </>
  );

  return (
    <div className={`app-shell ${focusOpen && activeTimer ? "focus-shell" : ""}`}>
      {!focusOpen && <motion.aside className={`sidebar ${mobileMenu ? "mobile-open" : ""}`} initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduceMotion ? 0 : 0.35, ease: "easeOut" }}>{navContent}</motion.aside>}
      {!focusOpen && mobileMenu && <button className="mobile-backdrop" onClick={() => setMobileMenu(false)} aria-label="Close navigation" />}
      <main className="main-area">
        {!focusOpen && <header className="topbar">
          <button className="mobile-menu-button icon-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle navigation"><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{section}</strong></div>
          <div className="topbar-actions">
            {activeTimer && <button className="topbar-timer" onClick={() => { setSection("Focus Timer"); setFocusOpen(true); }}><span className="live-dot" /> Session in progress <b>{formatClock(timerSeconds)}</b><ArrowRight size={14} /></button>}
            <button className="icon-button" aria-label="Open settings" onClick={() => changeSection("Settings")}><Settings2 size={18} /></button>
            <span className="avatar small-avatar">{initials(data.settings.studentName || "Student")}</span>
          </div>
        </header>}
        <div className={focusOpen ? "focus-content" : "page-content"}>
          {cloudError && <div className="cloud-alert" role="alert"><span>{cloudError}</span><button className="button button-small button-outline" onClick={() => setSaveRevision((revision) => revision + 1)}>Retry sync</button></div>}
          {saving && <div className="cloud-save-state" role="status">Saving securely to Supabase…</div>}
          <AnimatePresence mode="wait" initial={false}>
          <motion.div key={focusOpen && activeTimer ? "focus" : section} className={focusOpen ? "focus-transition" : "section-transition"} initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? undefined : { opacity: 0, y: -5 }} transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}>
          {focusOpen && activeTimer ? <FocusView timer={activeTimer} seconds={timerSeconds} subject={subjectFor(data.subjects, activeTimer.subjectId)} session={activeSession} pause={pauseTimer} resume={resumeTimer} finish={() => finishSession(activeTimer, true)} cancel={() => { if (window.confirm("Cancel this session? Its time will not count toward your study statistics.")) finishSession(activeTimer, false); }} exit={() => setFocusOpen(false)} />
            : section === "Dashboard" ? <Dashboard data={data} sessions={sessions} todaysSeconds={todaysSeconds} weeklySeconds={weeklySeconds} completedTasks={completedTasks} progress={dailyProgress} dateLabel={dateLabel} changeSection={changeSection} addTask={() => openTaskForm()} addSubject={() => openSubjectForm()} startTask={startTask} setTaskStatus={setTaskStatus} startDefault={() => {
              const nextSubject = data.subjects[0];
              if (nextSubject) beginSession(nextSubject.id, null, "Independent study", data.settings.defaultTimerMinutes);
              else { window.alert("Add a subject before starting a study session."); changeSection("My Subjects"); }
            }} />
            : section === "My Subjects" ? <SubjectsView data={data} sessions={sessions} tasks={data.tasks} add={() => openSubjectForm()} edit={openSubjectForm} remove={deleteSubject} />
            : section === "Study Tasks" ? <TasksView data={data} filter={taskFilter} setFilter={setTaskFilter} search={search} setSearch={setSearch} add={() => openTaskForm()} edit={openTaskForm} remove={deleteTask} start={startTask} setStatus={setTaskStatus} />
            : section === "Focus Timer" ? <TimerSetup data={data} activeTimer={activeTimer} start={beginSession} openFocus={() => setFocusOpen(true)} />
            : section === "Study History" ? <HistoryView data={data} filter={historyFilter} setFilter={setHistoryFilter} subject={historySubject} setSubject={setHistorySubject} />
            : section === "Analytics" ? <AnalyticsView data={data} sessions={sessions} />
            : <SettingsView data={data} email={session.user.email ?? ""} signOut={signOut} change={settingChange} testNotification={() => {
              if (typeof window.Notification === "undefined") { window.alert("Browser notifications are not supported here."); return; }
              if (Notification.permission === "granted") new Notification("ExamPilot is ready", { body: "Your study reminders are working." });
              else void Notification.requestPermission().then((permission) => {
                if (permission === "granted") new Notification("ExamPilot is ready", { body: "Your study reminders are working." });
                else window.alert("Notification permission was not granted.");
              });
            }} testAlarm={() => startAlarm()} stopAlarm={stopAlarm} alarmPlaying={alarmPlaying} />}
          </motion.div>
          </AnimatePresence>
        </div>
      </main>
      {!focusOpen && <nav className="mobile-nav">
        {navigation.slice(0, 5).map(({ name, icon: Icon }) => <button key={name} className={section === name ? "active" : ""} onClick={() => changeSection(name)}><Icon size={18} /><small>{name === "My Subjects" ? "Subjects" : name === "Study Tasks" ? "Tasks" : name === "Study History" ? "History" : name === "Dashboard" ? "Home" : "Focus"}</small></button>)}
      </nav>}
      <AnimatePresence>{modal && <ModalShell title={modal === "task" ? editingTask ? "Edit study task" : "Create a study task" : editingSubject ? "Edit subject" : "Add a subject"} close={() => setModal(null)}>
        {modal === "task" ? <form className="modal-form" onSubmit={onTaskSubmit}>
          <label>Task title<input name="title" autoFocus defaultValue={editingTask?.title} placeholder="e.g. Revise cell division" required /></label>
          <label>Subject<select name="subjectId" defaultValue={editingTask?.subjectId ?? data.subjects[0]?.id} required>{data.subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
          <label>Description <span className="optional">(optional)</span><textarea name="description" rows={3} defaultValue={editingTask?.description} placeholder="Add a few helpful details…" /></label>
          <div className="form-grid"><label>Study date<input type="date" name="studyDate" defaultValue={editingTask?.studyDate ?? today} required /></label><label>Estimated minutes<input type="number" min="1" name="estimatedMinutes" defaultValue={editingTask?.estimatedMinutes ?? 45} required /></label></div>
          <div className="form-grid"><label>Priority<select name="priority" defaultValue={editingTask?.priority ?? "Medium"}><option>Low</option><option>Medium</option><option>High</option></select></label><label>Status<select name="status" defaultValue={editingTask?.status ?? "Pending"}><option>Pending</option><option>In Progress</option><option>Completed</option></select></label></div>
          <div className="modal-actions"><button type="button" className="button button-muted" onClick={() => setModal(null)}>Cancel</button><button className="button button-primary">{editingTask ? "Save changes" : "Create task"}</button></div>
        </form> : <form className="modal-form" onSubmit={onSubjectSubmit}>
          <label>Subject name<input name="name" autoFocus defaultValue={editingSubject?.name} placeholder="e.g. Combined Mathematics" required /></label>
          <div className="color-field"><span>Choose a color</span><div className="color-options">{SUBJECT_COLORS.map((color) => <label key={color} style={{ "--swatch": color } as React.CSSProperties}><input type="radio" name="color" value={color} defaultChecked={editingSubject?.color === color || (!editingSubject && color === SUBJECT_COLORS[0])} /><span /></label>)}</div></div>
          <div className="form-grid"><label>Daily goal (minutes)<input type="number" min="0" name="dailyGoalMinutes" defaultValue={editingSubject?.dailyGoalMinutes ?? 60} /></label><label>Weekly goal (minutes)<input type="number" min="0" name="weeklyGoalMinutes" defaultValue={editingSubject?.weeklyGoalMinutes ?? 420} /></label></div>
          <div className="modal-actions"><button type="button" className="button button-muted" onClick={() => setModal(null)}>Cancel</button><button className="button button-primary">{editingSubject ? "Save changes" : "Add subject"}</button></div>
        </form>}
      </ModalShell>}</AnimatePresence>
      <AnimatePresence>{completedSession && <CompletionDialog session={completedSession} stopAlarm={stopAlarm} snooze={snoozeAlarm} snoozed={snoozed} alarmPlaying={alarmPlaying} dashboard={() => { setCompletedSession(null); changeSection("Dashboard"); }} />}</AnimatePresence>
      {alarmPlaying && !completedSession && <div className="alarm-toast"><span><AlarmClock size={17} /></span><strong>Time to focus!</strong><button className="button button-small button-muted" onClick={stopAlarm}>Stop alarm</button></div>}
    </div>
  );
}

function PageHeading({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description: string; actions?: React.ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1><p>{description}</p></div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}

function Dashboard({ data, sessions, todaysSeconds, weeklySeconds, completedTasks, progress, dateLabel, changeSection, addTask, addSubject, startTask, setTaskStatus, startDefault }: {
  data: StudyData; sessions: StudySession[]; todaysSeconds: number; weeklySeconds: number; completedTasks: number; progress: number; dateLabel: string;
  changeSection: (section: Section) => void; addTask: () => void; addSubject: () => void; startTask: (task: StudyTask) => void; setTaskStatus: (task: StudyTask, status: TaskStatus) => void; startDefault: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const today = getColomboDate();
  const todaysTasks = data.tasks.filter((task) => task.studyDate === today).sort((a, b) => Number(a.status === "Completed") - Number(b.status === "Completed")).slice(0, 5);
  const weekDays = getCurrentWeekDates().map((date) => {
    const seconds = getStudySecondsOnDate(data.sessions, date);
    return { day: new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "Asia/Colombo" }).format(new Date(`${date}T12:00:00+05:30`)), seconds, date };
  });
  const distribution = data.subjects.map((subject) => ({
    name: subject.name, seconds: sessions.filter((session) => session.subjectId === subject.id).reduce((sum, session) => sum + session.actualSeconds, 0), color: subject.color,
  })).filter((item) => item.seconds > 0);
  const recent = [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 4);
  const currentName = new Intl.DateTimeFormat("en", { month: "long", timeZone: "Asia/Colombo" }).format(new Date());
  const remaining = Math.max(0, data.settings.dailyGoalMinutes * 60 - todaysSeconds);
  return <div className="dashboard-page">
    <div className="welcome-row">
      <div><span className="eyebrow">{dateLabel}</span><h1>{greeting()}, {(data.settings.studentName || "Student").split(" ")[0]} <span className="wave">✨</span></h1><p>A little progress today goes a long way. Let&apos;s make it count.</p></div>
      <button className="button button-primary" onClick={startDefault}><Play size={16} fill="currentColor" /> Start studying <ArrowRight size={15} /></button>
    </div>
    <motion.section className="stat-grid" initial={reduceMotion ? false : "hidden"} animate="visible" variants={{ hidden: {}, visible: { transition: { staggerChildren: reduceMotion ? 0 : 0.08 } } }}>
      <StatCard label="Study time today" value={todaysSeconds} format={formatDuration} note={`${Math.round(progress)}% of daily goal`} icon={Clock3} progress={progress} />
      <StatCard label="This week" value={weeklySeconds} format={formatDuration} note={`Goal: ${formatDuration(data.settings.weeklyGoalMinutes * 60)}`} icon={Activity} tone="teal" progress={weeklySeconds / (data.settings.weeklyGoalMinutes * 60 || 1) * 100} />
      <StatCard label="Tasks completed" value={completedTasks} format={(value) => `${value}`} note={`of ${data.tasks.length} total tasks`} icon={CheckCircle2} tone="orange" progress={data.tasks.length ? completedTasks / data.tasks.length * 100 : 0} />
      <StatCard label="Study sessions" value={sessions.length} format={(value) => `${value}`} note="All-time completed" icon={Target} tone="pink" />
    </motion.section>
    <section className="goal-card">
      <div className="goal-copy"><span className="goal-icon"><Target size={19} /></span><div><strong>Daily study goal</strong><p>{formatDuration(todaysSeconds)} focused <span>·</span> {remaining ? `${formatDuration(remaining)} to go` : "Goal reached — amazing!"}</p></div></div>
      <div className="goal-progress"><div className="progress-track"><motion.span initial={{ width: 0 }} animate={{ width: `${progress}%` }} transition={{ duration: reduceMotion ? 0 : 0.85, ease: "easeOut" }} /></div><b>{Math.round(progress)}%</b></div>
    </section>
    <div className="dashboard-grid">
      <section className="panel tasks-panel">
        <PanelHeader title="Today’s tasks" subtitle={`${data.tasks.filter((task) => task.studyDate === today).length} planned for today`} action={<button className="text-button" onClick={() => changeSection("Study Tasks")}>View all <ArrowRight size={14} /></button>} />
        {todaysTasks.length ? <div className="task-list compact-list">{todaysTasks.map((task) => {
          const subject = subjectFor(data.subjects, task.subjectId);
          return <div className={`task-row ${task.status === "Completed" ? "task-done" : ""}`} key={task.id}>
            <button className={`check-button ${task.status === "Completed" ? "checked" : ""}`} onClick={() => setTaskStatus(task, task.status === "Completed" ? "Pending" : "Completed")} aria-label={task.status === "Completed" ? "Mark as pending" : "Complete task"}>{task.status === "Completed" && <Check size={14} />}</button>
            <div className="task-row-main"><strong>{task.title}</strong><span><i className="subject-dot" style={{ background: subject?.color ?? "#bbb" }} />{subject?.name ?? "Removed subject"} <b>·</b> {formatDuration(task.estimatedMinutes * 60)}</span></div>
            <span className={`priority priority-${task.priority.toLowerCase()}`}>{task.priority}</span>
            {task.status !== "Completed" && <button className="mini-play" onClick={() => startTask(task)} aria-label={`Start ${task.title}`}><Play size={14} fill="currentColor" /></button>}
          </div>;
        })}</div> : <EmptyState icon={ListChecks} title="Nothing planned for today" copy="Add a task to give your study session a clear direction." action={<button className="button button-small button-outline" onClick={addTask}><Plus size={14} /> Add task</button>} />}
        {todaysTasks.length > 0 && <button className="add-inline" onClick={addTask}><Plus size={14} /> Add a task</button>}
      </section>
      <section className="panel activity-panel">
        <PanelHeader title="Study activity" subtitle="Your last 7 days" action={<span className="chart-period">{currentName}</span>} />
        {sessions.length ? <div className="chart-wrap bar-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={weekDays} margin={{ top: 8, right: 3, left: -20, bottom: 0 }}><CartesianGrid vertical={false} stroke="#edf0f5" /><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#9197a8", fontSize: 11 }} dy={9} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#a1a6b3", fontSize: 10 }} tickFormatter={(value: number) => formatDuration(value)} /><Tooltip formatter={(value) => [formatDuration(Number(value)), "Study time"]} cursor={{ fill: "#f7f6ff" }} /><Bar dataKey="seconds" fill="#756cf4" radius={[5, 5, 2, 2]} maxBarSize={31} isAnimationActive={!reduceMotion} animationDuration={800} /></BarChart></ResponsiveContainer></div> : <EmptyState icon={Activity} title="Your week starts here" copy="Complete a focus session to see your study activity." />}
      </section>
      <section className="panel distribution-panel">
        <PanelHeader title="Subject distribution" subtitle="Where your focus goes" action={<button className="icon-link" onClick={() => changeSection("Analytics")} aria-label="View analytics"><ArrowRight size={16} /></button>} />
        {distribution.length ? <div className="distribution-content"><div className="chart-wrap pie-chart"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution} dataKey="seconds" nameKey="name" innerRadius={52} outerRadius={76} paddingAngle={4} stroke="none" isAnimationActive={!reduceMotion} animationDuration={850}>{distribution.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip formatter={(value) => [formatDuration(Number(value)), "Study time"]} /></PieChart></ResponsiveContainer><div className="pie-center"><strong>{formatDuration(sessions.reduce((sum, session) => sum + session.actualSeconds, 0))}</strong><span>total</span></div></div><div className="legend-list">{distribution.slice(0, 4).map((item) => <div key={item.name}><i style={{ background: item.color }} /><span>{item.name}</span><b>{formatDuration(item.seconds)}</b></div>)}</div></div> : <EmptyState icon={BookOpen} title="No subject study time yet" copy="Completed study sessions will show up here." />}
      </section>
      <section className="panel recent-panel">
        <PanelHeader title="Recent sessions" subtitle="Your latest focused moments" action={<button className="text-button" onClick={() => changeSection("Study History")}>See history <ArrowRight size={14} /></button>} />
        {recent.length ? <div className="session-list">{recent.map((session) => {
          const subject = subjectFor(data.subjects, session.subjectId);
          return <div className="session-row" key={session.id}><span className="session-subject-mark" style={{ background: `${subject?.color ?? "#aaa"}1c`, color: subject?.color ?? "#888" }}><BookOpen size={16} /></span><span className="session-row-title"><strong>{session.topic}</strong><small>{subject?.name ?? session.subjectName} · {formatDate(session.startedAt)}</small></span><b>{formatDuration(session.actualSeconds)}</b></div>;
        })}</div> : <EmptyState icon={Clock3} title="No sessions yet" copy="Start a focus timer and your completed sessions will appear here." />}
      </section>
      <section className="quick-panel">
        <div><span className="eyebrow">MAKE IT HAPPEN</span><h3>Ready for a focused session?</h3><p>Pick one thing. Give it your full attention.</p></div>
        <div className="quick-actions"><button onClick={addTask}><span><Plus size={17} /></span>Add task</button><button onClick={addSubject}><span><BookOpen size={17} /></span>Add subject</button><button onClick={() => changeSection("Focus Timer")}><span><Timer size={17} /></span>Focus timer</button></div>
      </section>
    </div>
  </div>;
}

function PanelHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) {
  return <div className="panel-header"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>;
}

function SubjectsView({ data, sessions, tasks, add, edit, remove }: {
  data: StudyData; sessions: StudySession[]; tasks: StudyTask[]; add: () => void; edit: (subject: Subject) => void; remove: (subject: Subject) => void;
}) {
  return <div>
    <PageHeading eyebrow="YOUR LEARNING" title="My subjects" description="Keep your subjects organized and your goals in sight." actions={<button className="button button-primary" onClick={add}><Plus size={16} /> Add subject</button>} />
    {data.subjects.length ? <div className="subject-grid">{data.subjects.map((subject) => {
      const completed = sessions.filter((session) => session.subjectId === subject.id);
      const totalSeconds = completed.reduce((sum, session) => sum + session.actualSeconds, 0);
      const currentWeek = getCurrentWeekDates();
      const weekSeconds = completed.filter((session) => currentWeek.includes(getColomboDate(new Date(session.startedAt)))).reduce((sum, session) => sum + session.actualSeconds, 0);
      const subjectTasks = tasks.filter((task) => task.subjectId === subject.id);
      const done = subjectTasks.filter((task) => task.status === "Completed").length;
      const goalPercent = Math.min(100, Math.round(weekSeconds / (subject.weeklyGoalMinutes * 60 || 1) * 100));
      return <article className="subject-card" key={subject.id} style={{ "--subject-color": subject.color } as React.CSSProperties}>
        <div className="subject-card-top"><span className="subject-large-dot" /><div className="subject-menu"><button className="icon-button" aria-label={`Edit ${subject.name}`} onClick={() => edit(subject)}><Settings2 size={16} /></button><button className="icon-button danger-hover" aria-label={`Delete ${subject.name}`} onClick={() => remove(subject)}><Trash2 size={16} /></button></div></div>
        <h2>{subject.name}</h2><p className="subject-card-meta">Added {formatDate(subject.createdAt, { month: "short", year: "numeric" })}</p>
        <div className="subject-card-stats"><div><strong>{formatDuration(totalSeconds)}</strong><span>Total study</span></div><div><strong>{formatDuration(weekSeconds)}</strong><span>This week</span></div></div>
        <div className="subject-card-footer"><span>{done}/{subjectTasks.length} tasks done</span><span>{goalPercent}% weekly goal</span></div>
        <div className="progress-track subject-progress"><span style={{ width: `${goalPercent}%` }} /></div>
      </article>;
    })}</div> : <EmptyState icon={BookOpen} title="Add your first subject" copy="Create subjects to keep study sessions and goals organized." action={<button className="button button-primary" onClick={add}><Plus size={15} /> Add subject</button>} />}
    <div className="info-note"><CircleHelp size={16} /><span>Removing a subject keeps its completed study sessions in your history and analytics.</span></div>
  </div>;
}

function TasksView({ data, filter, setFilter, search, setSearch, add, edit, remove, start, setStatus }: {
  data: StudyData; filter: string; setFilter: (filter: string) => void; search: string; setSearch: (search: string) => void;
  add: () => void; edit: (task: StudyTask) => void; remove: (task: StudyTask) => void; start: (task: StudyTask) => void; setStatus: (task: StudyTask, status: TaskStatus) => void;
}) {
  const today = getColomboDate();
  const filtered = data.tasks.filter((task) => {
    if (filter === "Today" && task.studyDate !== today) return false;
    if (filter === "Upcoming" && (task.studyDate <= today || task.status === "Completed")) return false;
    if (filter === "Completed" && task.status !== "Completed") return false;
    if (filter === "Pending" && task.status === "Completed") return false;
    const query = search.trim().toLowerCase();
    return !query || task.title.toLowerCase().includes(query) || task.description.toLowerCase().includes(query) || (subjectFor(data.subjects, task.subjectId)?.name ?? "").toLowerCase().includes(query);
  }).sort((a, b) => a.studyDate.localeCompare(b.studyDate) || Number(a.status === "Completed") - Number(b.status === "Completed"));
  const filters = ["All tasks", "Today", "Upcoming", "Completed", "Pending"];
  return <div>
    <PageHeading eyebrow="PLAN YOUR FOCUS" title="Study tasks" description="Turn your study goals into small, doable steps." actions={<button className="button button-primary" onClick={add}><Plus size={16} /> New task</button>} />
    <section className="panel task-manager">
      <div className="task-toolbar"><div className="filter-tabs">{filters.map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}{item === "All tasks" && <span>{data.tasks.length}</span>}</button>)}</div><label className="search-field"><Search size={16} /><input placeholder="Search tasks…" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
      {filtered.length ? <div className="managed-task-list">{filtered.map((task) => {
        const subject = subjectFor(data.subjects, task.subjectId);
        return <article key={task.id} className={`managed-task ${task.status === "Completed" ? "task-done" : ""}`}>
          <button className={`check-button ${task.status === "Completed" ? "checked" : ""}`} onClick={() => setStatus(task, task.status === "Completed" ? "Pending" : "Completed")} aria-label="Toggle completed">{task.status === "Completed" && <Check size={14} />}</button>
          <div className="managed-task-body"><div className="managed-task-title"><h3>{task.title}</h3><span className={`priority priority-${task.priority.toLowerCase()}`}>{task.priority}</span></div>{task.description && <p className="task-description">{task.description}</p>}<div className="task-meta"><span><i className="subject-dot" style={{ background: subject?.color ?? "#bbb" }} />{subject?.name ?? "Removed subject"}</span><span><CalendarDays size={13} />{task.studyDate === today ? "Today" : formatDate(`${task.studyDate}T12:00:00+05:30`)}</span><span><Clock3 size={13} />{formatDuration(task.estimatedMinutes * 60)}</span><span className={`status-label status-${task.status.toLowerCase().replace(" ", "-")}`}>{task.status}</span></div></div>
          <div className="managed-actions">{task.status !== "Completed" && <button className="button button-small button-outline" onClick={() => start(task)}><Play size={13} fill="currentColor" /> Study</button>}<button className="icon-button" aria-label={`Edit ${task.title}`} onClick={() => edit(task)}><Settings2 size={16} /></button><button className="icon-button danger-hover" aria-label={`Delete ${task.title}`} onClick={() => remove(task)}><Trash2 size={16} /></button></div>
        </article>;
      })}</div> : <EmptyState icon={ListChecks} title={data.tasks.length ? "No tasks match this view" : "Your plan starts here"} copy={data.tasks.length ? "Try a different filter or search term." : "Create a task to get your next study session moving."} action={!data.tasks.length && <button className="button button-primary" onClick={add}><Plus size={15} /> Create a task</button>} />}
    </section>
  </div>;
}

function TimerSetup({ data, activeTimer, start, openFocus }: {
  data: StudyData; activeTimer: ActiveTimer | null; start: (subjectId: string, taskId: string | null, topic: string, minutes: number) => void; openFocus: () => void;
}) {
  const [subjectId, setSubjectId] = useState(data.subjects[0]?.id ?? "");
  const [taskId, setTaskId] = useState("");
  const [topic, setTopic] = useState("");
  const [minutes, setMinutes] = useState(data.settings.defaultTimerMinutes);
  const [customMinutes, setCustomMinutes] = useState("");
  const tasks = data.tasks.filter((task) => task.subjectId === subjectId && task.status !== "Completed");
  const selectedTask = tasks.find((task) => task.id === taskId);
  const sessionSubject = activeTimer && subjectFor(data.subjects, activeTimer.subjectId);
  const presets = Array.from(new Set(data.settings.timerPresets.filter((value) => Number.isFinite(value) && value > 0)));
  if (activeTimer) return <div className="timer-page"><PageHeading eyebrow="FOCUS MODE" title="Your session is in progress" description="You can leave this page while the timer keeps track of your study time." /><div className="active-session-card"><div className="active-session-orb"><Timer size={27} /></div><div><span className="eyebrow">CURRENT SESSION</span><h2>{activeTimer.topic}</h2><p>{sessionSubject?.name ?? "Removed subject"} <span>·</span> {formatDuration(activeTimer.plannedMinutes * 60)} session</p></div><button className="button button-primary" onClick={openFocus}><Focus size={16} /> Return to focus</button></div><p className="timer-note"><span className="live-dot" /> Your timer continues in the background. It will be saved automatically when time is up.</p></div>;
  return <div className="timer-page">
    <PageHeading eyebrow="MAKE SPACE TO FOCUS" title="Focus timer" description="One task, one session. Your timer keeps running even if you switch tabs." />
    <div className="timer-setup-layout"><div className="panel timer-form-panel">
      <div className="timer-form-heading"><span className="timer-large-icon"><Timer size={21} /></span><div><h2>Set up your session</h2><p>Choose what you&apos;ll focus on.</p></div></div>
      {!data.subjects.length ? <EmptyState icon={BookOpen} title="Add a subject first" copy="You need at least one subject to start a focus session." /> : <form onSubmit={(event) => { event.preventDefault(); const actualMinutes = customMinutes ? Number(customMinutes) : minutes; if (actualMinutes > 0) start(subjectId, taskId || null, (selectedTask?.title ?? topic.trim()) || "Independent study", actualMinutes); }}>
        <label className="field-label">Subject<select value={subjectId} onChange={(event) => { setSubjectId(event.target.value); setTaskId(""); }} required>{data.subjects.map((subject) => <option value={subject.id} key={subject.id}>{subject.name}</option>)}</select></label>
        <label className="field-label">What are you studying?<select value={taskId} onChange={(event) => setTaskId(event.target.value)}><option value="">Independent study / custom topic</option>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label>
        {!selectedTask && <label className="field-label">Study topic<input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. Cell structure and function" /></label>}
        <div className="field-label">Session length</div><div className="preset-row">{presets.map((preset) => <button type="button" className={`preset-chip ${!customMinutes && minutes === preset ? "selected" : ""}`} onClick={() => { setMinutes(preset); setCustomMinutes(""); }} key={preset}>{preset}<small>min</small></button>)}<button type="button" className={`preset-chip ${customMinutes ? "selected" : ""}`} onClick={() => setCustomMinutes(customMinutes || "75")}>Custom</button></div>
        {customMinutes && <label className="field-label custom-time-field">Custom minutes<input type="number" min="1" max="600" value={customMinutes} onChange={(event) => setCustomMinutes(event.target.value)} autoFocus required /></label>}
        <button className="button button-primary button-start-session" type="submit"><Play size={16} fill="currentColor" /> Start studying <ArrowRight size={15} /></button>
      </form>}
    </div><aside className="timer-side-column"><div className="focus-quote"><span><Sparkles size={17} /></span><h3>Make this moment count.</h3><p>Put away distractions and give yourself permission to focus on just one thing.</p></div><div className="panel timer-tips"><h3><Focus size={16} /> A little focus ritual</h3><ul><li><span>01</span> Pick one clear goal for this session.</li><li><span>02</span> Silence notifications and settle in.</li><li><span>03</span> Take a short break when you finish.</li></ul></div></aside></div>
  </div>;
}

function FocusView({ timer, seconds, subject, session, pause, resume, finish, cancel, exit }: {
  timer: ActiveTimer; seconds: number; subject?: Subject; session?: StudySession; pause: () => void; resume: () => void; finish: () => void; cancel: () => void; exit: () => void;
}) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);
  const elapsed = timer.plannedMinutes * 60 - seconds;
  const progress = Math.min(100, (elapsed / (timer.plannedMinutes * 60)) * 100);
  const isPaused = timer.runningSince === null;
  useEffect(() => {
    const syncFullscreenState = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setFullscreenError(null);
    };
    document.addEventListener("fullscreenchange", syncFullscreenState);
    syncFullscreenState();
    return () => document.removeEventListener("fullscreenchange", syncFullscreenState);
  }, []);
  async function toggleFullscreen() {
    setFullscreenError(null);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch {
      setFullscreenError("Your browser couldn't enter full screen. Check its permissions and try again.");
    }
  }
  async function leaveFocus() {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        setFullscreenError("Couldn't exit full screen. Press Esc to leave full screen, then try again.");
        return;
      }
    }
    exit();
  }
  return <div className="focus-mode">
    <header className="focus-top"><a className="brand" href="#" onClick={(event) => event.preventDefault()}><span className="brand-mark"><GraduationCap size={21} /></span><span><strong>exam<span>pilot</span></strong><small>Study with purpose</small></span></a><div className="focus-top-actions"><button type="button" className="button button-muted focus-fullscreen-toggle" onClick={toggleFullscreen} title={isFullscreen ? "Exit full screen" : "Enter full screen"} aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"} aria-pressed={isFullscreen}>{isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button><button type="button" className="button button-muted" onClick={leaveFocus}><ChevronLeft size={16} /> Leave focus mode</button></div></header>
    {fullscreenError && <p className="focus-fullscreen-error" role="status">{fullscreenError}</p>}
    <div className="focus-center"><span className="focus-eyebrow"><span className="live-dot" /> {isPaused ? "SESSION PAUSED" : "FOCUS SESSION"}</span><div className="focus-subject" style={{ "--subject-color": subject?.color ?? "#6c63ff" } as React.CSSProperties}><span />{subject?.name ?? "Removed subject"}</div><h1>{timer.topic}</h1>
      <div className={`timer-ring ${isPaused ? "is-paused" : "is-running"}`} style={{ "--progress": `${progress}%` } as React.CSSProperties}><div><strong>{formatClock(seconds)}</strong><span>{isPaused ? "paused" : "remaining"}</span></div></div>
      <div className="focus-progress-text"><span>{Math.floor(progress)}% complete</span><span>{formatDuration(timer.plannedMinutes * 60)} planned</span></div><div className="focus-progress-bar"><span style={{ width: `${progress}%` }} /></div>
      <div className="focus-session-meta"><span><Clock3 size={14} /> Started {new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Colombo" }).format(new Date(timer.startedAt))}</span>{session?.taskId && <span><CheckCircle2 size={14} /> Task session</span>}</div>
      <div className="focus-controls">{isPaused ? <button className="button button-primary" onClick={resume}><Play size={16} fill="currentColor" /> Resume</button> : <button className="button button-primary" onClick={pause}><Pause size={16} fill="currentColor" /> Pause</button>}<button className="button button-outline" onClick={finish}><Check size={16} /> Finish session</button><button className="button button-quiet" onClick={cancel}>Cancel</button></div>
      <p className="focus-motivation"><Sparkles size={15} /> Be where your feet are. You&apos;re doing great.</p>
    </div><div className="focus-footer">Your progress is saved automatically <span>·</span> You can leave this screen without stopping your timer</div>
  </div>;
}

function HistoryView({ data, filter, setFilter, subject, setSubject }: {
  data: StudyData; filter: DateFilter; setFilter: (filter: DateFilter) => void; subject: string; setSubject: (subject: string) => void;
}) {
  const [fromDate, setFromDate] = useState(dateOffset(-30));
  const [toDate, setToDate] = useState(getColomboDate());
  const [expanded, setExpanded] = useState<string | null>(null);
  const allSessions = [...data.sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const visible = allSessions.filter((session) => {
    const day = getColomboDate(new Date(session.startedAt));
    if (filter === "Today" && day !== getColomboDate()) return false;
    if (filter === "Yesterday" && day !== dateOffset(-1)) return false;
    if (filter === "Last 7 Days" && (day < dateOffset(-6) || day > getColomboDate())) return false;
    if (filter === "Last 30 Days" && (day < dateOffset(-29) || day > getColomboDate())) return false;
    if (filter === "Custom date range" && (day < fromDate || day > toDate)) return false;
    return subject === "All subjects" || session.subjectId === subject;
  });
  const filters: DateFilter[] = ["Today", "Yesterday", "Last 7 Days", "Last 30 Days", "All time"];
  return <div><PageHeading eyebrow="LOOK HOW FAR YOU’VE COME" title="Study history" description="Every session tells a story. Browse your focused time here." />
    <section className="panel history-panel"><div className="history-toolbar"><div className="filter-tabs history-tabs">{filters.map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>)}<button className={filter === "Custom date range" ? "active" : ""} onClick={() => setFilter("Custom date range")}>Custom range</button></div><select className="compact-select" value={subject} onChange={(event) => setSubject(event.target.value)}><option>All subjects</option>{data.subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
      {filter === "Custom date range" && <div className="date-range"><label>From<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label><ArrowRight size={15} /><label>To<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label></div>}
      {visible.length ? <div className="history-list">{visible.map((session) => {
        const subjectInfo = subjectFor(data.subjects, session.subjectId);
        const isCompleted = session.status === "Completed";
        const task = data.tasks.find((item) => item.id === session.taskId);
        return <div className={`history-item ${expanded === session.id ? "expanded" : ""}`} key={session.id}><button className="history-item-main" onClick={() => setExpanded(expanded === session.id ? null : session.id)}>
          <span className="history-icon" style={{ "--subject-color": subjectInfo?.color ?? "#9a98ad" } as React.CSSProperties}><BookOpen size={17} /></span><span className="history-title"><strong>{session.topic}</strong><small>{subjectInfo?.name ?? session.subjectName} <span>·</span> {formatDate(session.startedAt, { weekday: "short", month: "short", day: "numeric" })}</small></span><span className="history-time">{isCompleted ? formatDuration(session.actualSeconds) : "—"}</span><span className={`session-status ${isCompleted ? "completed" : session.status.toLowerCase()}`}>{session.status}</span><ChevronDown size={16} className="expand-chevron" />
        </button>{expanded === session.id && <div className="history-details"><div><span>Started</span><b>{new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Colombo" }).format(new Date(session.startedAt))}</b></div><div><span>Finished</span><b>{session.endedAt ? new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Colombo" }).format(new Date(session.endedAt)) : "In progress"}</b></div><div><span>Planned</span><b>{formatDuration(session.plannedMinutes * 60)}</b></div><div><span>Actual focused time</span><b>{formatDuration(session.actualSeconds)}</b></div><div><span>Task</span><b>{task?.title ?? session.taskTitle ?? (session.taskId ? "Deleted task" : "Independent study")}</b></div></div>}</div>;
      })}</div> : <EmptyState icon={Clock3} title="No sessions in this period" copy="Completed sessions will show up here. Canceled sessions are kept for reference, but don’t count toward study time." />}
    </section>
  </div>;
}

function AnalyticsView({ data, sessions }: { data: StudyData; sessions: StudySession[] }) {
  const reduceMotion = useReducedMotion();
  const completed = getCompletedSessions(data.sessions);
  const totalSeconds = completed.reduce((sum, session) => sum + session.actualSeconds, 0);
  const studyDays = new Set(completed.map((session) => getColomboDate(new Date(session.startedAt))));
  const subjectStats = new Map<string, { name: string; color: string; seconds: number; count: number }>();
  for (const session of completed) {
    const subject = subjectFor(data.subjects, session.subjectId);
    const key = session.subjectId ?? `removed:${session.subjectName}`;
    const existing = subjectStats.get(key) ?? { name: subject?.name ?? session.subjectName, color: subject?.color ?? "#aaa", seconds: 0, count: 0 };
    existing.seconds += session.actualSeconds;
    existing.count += 1;
    subjectStats.set(key, existing);
  }
  const distribution = Array.from(subjectStats.values()).sort((a, b) => b.seconds - a.seconds);
  const today = getColomboDate();
  const currentWeekDates = getCurrentWeekDates();
  const days = currentWeekDates.map((date) => {
    const seconds = getStudySecondsOnDate(data.sessions, date);
    return { day: new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "Asia/Colombo" }).format(new Date(`${date}T12:00:00+05:30`)), seconds, date };
  });
  const weeklyTrend = Array.from({ length: 8 }, (_, index) => {
    const weekStart = dateOffset((index - 7) * 7, new Date(`${currentWeekDates[0]}T12:00:00+05:30`));
    const weekDates = Array.from({ length: 7 }, (_, offset) => dateOffset(offset, new Date(`${weekStart}T12:00:00+05:30`)));
    const seconds = weekDates.reduce((sum, date) => sum + getStudySecondsOnDate(data.sessions, date), 0);
    return { week: index === 7 ? "This week" : formatDate(`${weekStart}T12:00:00+05:30`, { month: "short", day: "numeric" }), seconds };
  });
  const daySeconds = Array.from(studyDays).reduce((sum, date) => sum + getStudySecondsOnDate(data.sessions, date), 0);
  const avgPerDay = studyDays.size ? daySeconds / studyDays.size : 0;
  const mostStudied = distribution[0];
  const leastStudied = distribution.length ? distribution[distribution.length - 1] : undefined;
  let longestStreak = 0;
  let streak = 0;
  let previousDayIndex: number | null = null;
  for (const date of Array.from(studyDays).sort()) {
    const dayIndex = Date.parse(`${date}T00:00:00Z`) / 86_400_000;
    streak = previousDayIndex !== null && dayIndex === previousDayIndex + 1 ? streak + 1 : 1;
    longestStreak = Math.max(longestStreak, streak);
    previousDayIndex = dayIndex;
  }
  let currentStreak = 0;
  const streakOffset = studyDays.has(today) ? 0 : studyDays.has(dateOffset(-1)) ? 1 : -1;
  for (let i = streakOffset; i >= 0 && studyDays.has(dateOffset(-i)); i++) currentStreak += 1;
  const weekdayTotals = new Map<string, number>();
  for (const session of completed) {
    const dayName = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "Asia/Colombo" }).format(new Date(session.startedAt));
    weekdayTotals.set(dayName, (weekdayTotals.get(dayName) ?? 0) + session.actualSeconds);
  }
  const bestStudyDay = Array.from(weekdayTotals).sort((a, b) => b[1] - a[1])[0];
  const heatmap = Array.from({ length: 154 }, (_, index) => {
    const date = dateOffset(index - 153);
    return { date, seconds: getStudySecondsOnDate(data.sessions, date) };
  });
  const totalActiveDays = studyDays.size;
  const averageSession = completed.length ? totalSeconds / completed.length : 0;
  const hasData = completed.length > 0;
  return <div><PageHeading eyebrow="YOUR PROGRESS, AT A GLANCE" title="Analytics" description="A clear picture of your study habits, built from your completed sessions." />
    {hasData ? <>
      <section className="analytics-stat-grid">
        <div className="analytics-stat"><span className="stat-icon purple"><Clock3 size={18} /></span><small>Total study time</small><strong>{formatDuration(totalSeconds)}</strong><span>Across all completed sessions</span></div>
        <div className="analytics-stat"><span className="stat-icon teal"><CheckCircle2 size={18} /></span><small>Completed sessions</small><strong>{completed.length}</strong><span>Average {formatDuration(averageSession)} per session</span></div>
        <div className="analytics-stat"><span className="stat-icon orange"><Flame size={18} /></span><small>Current streak</small><strong>{currentStreak} <em>days</em></strong><span>Longest streak: {longestStreak} days</span></div>
        <div className="analytics-stat"><span className="stat-icon pink"><CalendarDays size={18} /></span><small>Active study days</small><strong>{totalActiveDays}</strong><span>Average {formatDuration(avgPerDay)} per active day</span></div>
      </section>
      <div className="analytics-grid">
        <section className="panel analytics-bar-panel"><PanelHeader title="Day-wise study time" subtitle="Focused time each day this week" /> <div className="chart-wrap analytics-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={days} margin={{ top: 10, right: 6, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="#edf0f5" /><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#9197a8", fontSize: 11 }} dy={8} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#a1a6b3", fontSize: 10 }} tickFormatter={(value: number) => formatDuration(value)} /><Tooltip formatter={(value) => [formatDuration(Number(value)), "Study time"]} /><Bar dataKey="seconds" fill="#756cf4" radius={[7, 7, 2, 2]} maxBarSize={38} isAnimationActive={!reduceMotion} animationDuration={850} /></BarChart></ResponsiveContainer></div></section>
        <section className="panel analytics-distribution"><PanelHeader title="Subject distribution" subtitle="Total focused time by subject" /><div className="analytics-pie-layout"><div className="chart-wrap analytics-pie"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution} dataKey="seconds" nameKey="name" innerRadius={49} outerRadius={72} paddingAngle={4} stroke="none" isAnimationActive={!reduceMotion} animationDuration={900}>{distribution.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip formatter={(value) => [formatDuration(Number(value)), "Study time"]} /></PieChart></ResponsiveContainer></div><div className="legend-list">{distribution.map((item) => <div key={item.name}><i style={{ background: item.color }} /><span>{item.name}</span><b>{formatDuration(item.seconds)}</b></div>)}</div></div></section>
        <section className="panel analytics-trend"><PanelHeader title="Weekly study trends" subtitle="Your focused time over the past eight weeks" /><div className="chart-wrap trend-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={weeklyTrend} margin={{ top: 10, right: 10, left: -17, bottom: 0 }}><CartesianGrid vertical={false} stroke="#edf0f5" /><XAxis dataKey="week" axisLine={false} tickLine={false} tick={{ fill: "#9197a8", fontSize: 10 }} dy={8} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#a1a6b3", fontSize: 10 }} tickFormatter={(value: number) => formatDuration(value)} /><Tooltip formatter={(value) => [formatDuration(Number(value)), "Study time"]} /><Line type="monotone" dataKey="seconds" stroke="#756cf4" strokeWidth={2.5} dot={{ fill: "#756cf4", stroke: "white", strokeWidth: 2, r: 4 }} activeDot={{ r: 6 }} isAnimationActive={!reduceMotion} animationDuration={900} /></LineChart></ResponsiveContainer></div></section>
        <section className="panel performance-panel"><PanelHeader title="Subject performance" subtitle="Goals, completed tasks and focused time" />{data.subjects.length ? <div className="performance-list">{data.subjects.map((subject) => {
          const stats = subjectStats.get(subject.id);
          const minutes = stats?.seconds ?? 0;
          const weeklyMinutes = sessions.filter((session) => session.subjectId === subject.id && session.startedAt >= new Date(`${dateOffset(-6)}T00:00:00+05:30`).toISOString()).reduce((sum, session) => sum + session.actualSeconds, 0) / 60;
          const percent = Math.min(100, Math.round(weeklyMinutes / (subject.weeklyGoalMinutes || 1) * 100));
          const subjectTasks = data.tasks.filter((task) => task.subjectId === subject.id);
          const completedCount = subjectTasks.filter((task) => task.status === "Completed").length;
          return <div className="performance-row" key={subject.id}><div className="performance-title"><i style={{ background: subject.color }} /><strong>{subject.name}</strong><span>{formatDuration(minutes)}</span></div><div className="performance-progress"><span className="progress-track"><span style={{ width: `${percent}%`, background: subject.color }} /></span><small>{percent}% of weekly goal</small><small>{completedCount}/{subjectTasks.length} tasks</small></div></div>;
        })}</div> : <p className="muted-copy">Add subjects to track progress by subject.</p>}</section>
        <section className="panel heatmap-panel"><PanelHeader title="Study consistency" subtitle="Your daily study activity over the past 22 weeks" /><div className="heatmap-summary"><div><Flame size={16} /><strong>{currentStreak} day streak</strong></div><span>Longest streak: <b>{longestStreak} days</b></span><span><b>{totalActiveDays}</b> active days total</span></div><div className="heatmap-scroll"><div className="heatmap-grid">{heatmap.map((day) => {
          const hours = day.seconds / 3600;
          const level = day.seconds === 0 ? 0 : hours < 1 ? 1 : hours < 2 ? 2 : hours < 4 ? 3 : 4;
          return <span key={day.date} className={`heatmap-day level-${level}`} title={`${formatDate(`${day.date}T12:00:00+05:30`, { month: "short", day: "numeric" })}: ${formatDuration(day.seconds)} studied`} />;
        })}</div></div><div className="heatmap-legend"><span>Less</span>{[0, 1, 2, 3, 4].map((level) => <i className={`heatmap-day level-${level}`} key={level} />)}<span>More</span></div></section>
        <section className="panel highlights-panel"><PanelHeader title="Little highlights" subtitle="A few things your data says" /><div className="highlight-item"><span className="highlight-icon purple"><TrendingUp size={17} /></span><div><small>Most studied subject</small><strong>{mostStudied?.name ?? "—"}</strong><span>{mostStudied ? `${formatDuration(mostStudied.seconds)} focused` : "No sessions yet"}</span></div><ArrowUpRight size={17} /></div><div className="highlight-item"><span className="highlight-icon orange"><ArrowDownRight size={17} /></span><div><small>Least studied subject</small><strong>{leastStudied?.name ?? "—"}</strong><span>{leastStudied ? `${formatDuration(leastStudied.seconds)} focused` : "No sessions yet"}</span></div><ArrowDownRight size={17} /></div><div className="highlight-item"><span className="highlight-icon teal"><CalendarDays size={17} /></span><div><small>Average daily study time</small><strong>{formatDuration(avgPerDay)}</strong><span>On days you studied</span></div><Activity size={17} /></div><div className="highlight-item"><span className="highlight-icon purple"><Clock3 size={17} /></span><div><small>Best study day</small><strong>{bestStudyDay?.[0] ?? "—"}</strong><span>{bestStudyDay ? `${formatDuration(bestStudyDay[1])} focused` : "No sessions yet"}</span></div><TrendingUp size={17} /></div></section>
      </div>
    </> : <section className="panel analytics-empty-panel"><EmptyState icon={TrendingUp} title="Your progress starts with one session" copy="Once you complete a focus session, you’ll find your study trends, subject breakdown and consistency here." /></section>}
  </div>;
}

function SettingsView({ data, email, signOut, change, testNotification, testAlarm, stopAlarm, alarmPlaying }: {
  data: StudyData; email: string; signOut: () => void; change: <K extends keyof StudySettings>(key: K, value: StudySettings[K]) => void; testNotification: () => void; testAlarm: () => void; stopAlarm: () => void; alarmPlaying: boolean;
}) {
  const [name, setName] = useState(data.settings.studentName);
  const [presets, setPresets] = useState(data.settings.timerPresets.join(", "));
  async function toggleNotifications(enabled: boolean) {
    if (!enabled) { change("notificationEnabled", false); return; }
    if (typeof window.Notification === "undefined") { window.alert("Browser notifications are not supported in this browser."); return; }
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission === "granted") change("notificationEnabled", true);
    else window.alert("Notification permission was not granted. You can enable it in your browser settings.");
  }
  return <div><PageHeading eyebrow="MAKE EXAMPILOT YOURS" title="Settings" description="Set a few preferences to make your study space feel right." />
    <div className="settings-layout"><section className="panel settings-panel"><div className="settings-section"><div className="settings-section-heading"><span className="settings-icon purple"><GraduationCap size={17} /></span><div><h2>Your profile</h2><p>A name makes your dashboard feel a little more personal.</p></div></div><label className="field-label settings-field">Student name<div className="inline-input"><input value={name} onChange={(event) => setName(event.target.value)} onBlur={() => change("studentName", name.trim())} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); change("studentName", name.trim()); (event.target as HTMLInputElement).blur(); } }} placeholder="What should we call you?" /><button className="button button-small button-outline" onClick={() => change("studentName", name.trim())}>Save</button></div></label></div>
      <div className="settings-section"><div className="settings-section-heading"><span className="settings-icon teal"><Target size={17} /></span><div><h2>Your study goals</h2><p>Keep your goals achievable. You can always adjust them.</p></div></div><div className="settings-number-grid"><label className="field-label">Daily goal <span className="input-with-unit"><input type="number" min="0" value={data.settings.dailyGoalMinutes} onChange={(event) => change("dailyGoalMinutes", Number(event.target.value))} /><i>minutes</i></span></label><label className="field-label">Weekly goal <span className="input-with-unit"><input type="number" min="0" value={data.settings.weeklyGoalMinutes} onChange={(event) => change("weeklyGoalMinutes", Number(event.target.value))} /><i>minutes</i></span></label></div></div>
      <div className="settings-section"><div className="settings-section-heading"><span className="settings-icon orange"><Timer size={17} /></span><div><h2>Timer preferences</h2><p>Choose your default session length and quick presets.</p></div></div><div className="settings-number-grid"><label className="field-label">Default session length <span className="input-with-unit"><input type="number" min="1" value={data.settings.defaultTimerMinutes} onChange={(event) => change("defaultTimerMinutes", Number(event.target.value))} /><i>minutes</i></span></label><label className="field-label">Timer presets <input value={presets} onChange={(event) => setPresets(event.target.value)} onBlur={() => { const values = presets.split(",").map((item) => Number(item.trim())).filter((item) => Number.isInteger(item) && item > 0 && item <= 600); if (values.length) change("timerPresets", Array.from(new Set(values))); else setPresets(data.settings.timerPresets.join(", ")); }} placeholder="25, 45, 50, 60" /><small className="field-hint">Separate minutes with commas.</small></label></div></div>
      <div className="settings-section">
        <div className="settings-section-heading"><span className="settings-icon pink"><Bell size={17} /></span><div><h2>Reminders &amp; sound</h2><p>Get a gentle cue when your focus time is up.</p></div></div>
        <SettingToggle label="Alarm sound" description="Play a soft tone when a session ends." checked={data.settings.alarmEnabled} onChange={(checked) => change("alarmEnabled", checked)} />
        <div className="alarm-settings">
          <label className="field-label">Alarm volume <span className="volume-value">{data.settings.alarmVolume}%</span><input type="range" min="0" max="100" step="1" value={data.settings.alarmVolume} onChange={(event) => change("alarmVolume", Number(event.target.value))} aria-label="Alarm volume" aria-valuetext={`${data.settings.alarmVolume}%`} /></label>
          <label className="field-label">Alarm sound<select value={data.settings.alarmSound} onChange={(event) => change("alarmSound", event.target.value as AlarmSound)}><option value="Chime">Bright chime</option><option value="Bell">Warm bell</option><option value="Soft">Soft tones</option></select></label>
        </div>
        <div className="setting-test-row"><button className="button button-small button-outline" onClick={alarmPlaying ? stopAlarm : testAlarm}>{alarmPlaying ? "Stop alarm" : "Test alarm"}</button></div>
        <SettingToggle label="Browser notifications" description="Show a notification when a session is complete." checked={data.settings.notificationEnabled} onChange={(checked) => void toggleNotifications(checked)} />
        <div className="setting-test-row"><button className="button button-small button-outline" onClick={testNotification}><Bell size={13} /> Test notification</button></div>
      </div>
      <div className="settings-section"><div className="settings-section-heading"><span className="settings-icon purple"><Sun size={17} /></span><div><h2>Appearance</h2><p>Choose the look that works best for you.</p></div></div><div className="theme-options"><button className={data.settings.theme === "Light" ? "selected" : ""} onClick={() => change("theme", "Light")}><Sun size={17} /><span>Light</span>{data.settings.theme === "Light" && <Check size={15} />}</button><button className={data.settings.theme === "Dark" ? "selected" : ""} onClick={() => change("theme", "Dark")}><Moon size={17} /><span>Dark</span>{data.settings.theme === "Dark" && <Check size={15} />}</button></div></div>
      <div className="settings-section last-setting-section"><div className="settings-section-heading"><span className="settings-icon teal"><CheckCircle2 size={17} /></span><div><h2>Account</h2><p>Your cloud study data is private to this signed-in account.</p></div></div><div className="settings-account-row"><span>{email}</span><button className="button button-small button-outline" onClick={signOut}>Sign out</button></div></div>
    </section><aside className="settings-aside"><div className="focus-quote"><span><Sparkles size={17} /></span><h3>Your goals don&apos;t need to be perfect.</h3><p>They just need to be yours. Make a plan that feels good to show up for.</p></div><div className="panel privacy-note"><CheckCircle2 size={18} /><div><strong>Your data stays yours</strong><p>Supabase Row Level Security isolates your study records to this account.</p></div></div></aside></div>
  </div>;
}

function SettingToggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <div className="setting-toggle-row"><div><strong>{label}</strong><p>{description}</p></div><button role="switch" aria-checked={checked} className={`toggle ${checked ? "on" : ""}`} onClick={() => onChange(!checked)}><span /></button></div>;
}

function ModalShell({ title, children, close }: { title: string; children: React.ReactNode; close: () => void }) {
  const reduceMotion = useReducedMotion();
  return <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.18 }} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><motion.section className="modal-card" initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.99 }} transition={{ type: "spring", stiffness: 300, damping: 26 }} role="dialog" aria-modal="true" aria-labelledby="modal-heading"><div className="modal-header"><h2 id="modal-heading">{title}</h2><button className="icon-button" onClick={close} aria-label="Close dialog"><X size={19} /></button></div>{children}</motion.section></motion.div>;
}

function CompletionDialog({ session, stopAlarm, snooze, snoozed, alarmPlaying, dashboard }: { session: StudySession; stopAlarm: () => void; snooze: () => void; snoozed: boolean; alarmPlaying: boolean; dashboard: () => void }) {
  const reduceMotion = useReducedMotion();
  const subjectName = session.subjectName;
  return <motion.div className="modal-backdrop completion-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.2 }}><motion.section className="completion-card" initial={reduceMotion ? false : { opacity: 0, y: 20, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduceMotion ? undefined : { opacity: 0, y: 12, scale: 0.98 }} transition={{ type: "spring", stiffness: 280, damping: 25 }} role="dialog" aria-modal="true" aria-labelledby="completion-title">
    <button className="completion-close icon-button" onClick={dashboard} aria-label="Back to dashboard"><X size={19} /></button>
    <div className="completion-confetti"><div className="confetti-field" aria-hidden="true">{Array.from({ length: 10 }, (_, index) => <i key={index} />)}</div><span>✦</span><Check size={28} /><span>✦</span></div>
    <span className="eyebrow">SESSION COMPLETE</span><h2 id="completion-title">Fantastic work!</h2>
    <p>You just invested {formatDuration(session.actualSeconds)} in your future. Take a moment to feel good about that.</p>
    <div className="completion-details">
      <div><span>Subject</span><strong>{subjectName}</strong></div><div><span>{session.taskId ? "Task" : "Study topic"}</span><strong>{session.topic}</strong></div>
      <div><span>Planned duration</span><strong>{formatDuration(session.plannedMinutes * 60)}</strong></div><div><span>Actual focused time</span><strong>{formatDuration(session.actualSeconds)}</strong></div>
      <div><span>Completion status</span><strong>Completed</strong></div>
    </div>
    {alarmPlaying && <div className="completion-alarm-actions"><button className="button button-outline stop-alarm-button" onClick={stopAlarm}><AlarmClock size={15} /> Stop alarm</button><button className="button button-quiet" onClick={snooze}><Clock3 size={15} /> Snooze 5 min</button></div>}
    {snoozed && <div className="snooze-status"><span className="live-dot" /> Alarm snoozed for 5 minutes <button onClick={stopAlarm}>Cancel</button></div>}
    <button className="button button-primary completion-button" onClick={dashboard}>Back to dashboard <ArrowRight size={15} /></button>
  </motion.section></motion.div>;
}
