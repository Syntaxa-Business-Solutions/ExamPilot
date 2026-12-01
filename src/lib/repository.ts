import { Priority, SessionStatus, TaskStatus } from "@/lib/study";

export function isPriority(value: unknown): value is Priority {
  return value === "Low" || value === "Medium" || value === "High";
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return value === "Pending" || value === "In Progress" || value === "Completed";
}

export function isSessionStatus(value: unknown): value is SessionStatus {
  return value === "Active" || value === "Paused" || value === "Completed" || value === "Cancelled";
}

