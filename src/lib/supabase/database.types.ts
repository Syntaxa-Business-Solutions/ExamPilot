type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      profiles: Table<
        { id: string; full_name: string; legacy_imported_at: string | null; created_at: string; updated_at: string },
        { id: string; full_name?: string; legacy_imported_at?: string | null },
        { full_name?: string; legacy_imported_at?: string | null }
      >;
      subjects: Table<
        { id: string; user_id: string; legacy_id: string | null; name: string; color: string; daily_goal_minutes: number; weekly_goal_minutes: number; created_at: string },
        { id?: string; user_id: string; legacy_id?: string | null; name: string; color: string; daily_goal_minutes: number; weekly_goal_minutes: number; created_at?: string }
      >;
      tasks: Table<
        { id: string; user_id: string; legacy_id: string | null; subject_id: string; title: string; description: string; study_date: string; estimated_minutes: number; priority: string; status: string; created_at: string; updated_at: string },
        { id?: string; user_id: string; legacy_id?: string | null; subject_id: string; title: string; description: string; study_date: string; estimated_minutes: number; priority: string; status: string; created_at?: string; updated_at?: string }
      >;
      study_sessions: Table<
        { id: string; user_id: string; legacy_id: string | null; subject_id: string | null; subject_name: string; task_id: string | null; task_title: string | null; topic: string; planned_minutes: number; actual_seconds: number; started_at: string; ended_at: string | null; status: string; accumulated_seconds: number; running_since: string | null; created_at: string },
        { id?: string; user_id: string; legacy_id?: string | null; subject_id?: string | null; subject_name: string; task_id?: string | null; task_title?: string | null; topic: string; planned_minutes: number; actual_seconds?: number; started_at: string; ended_at?: string | null; status: string; accumulated_seconds?: number; running_since?: string | null; created_at?: string }
      >;
      user_settings: Table<
        { user_id: string; student_name: string; daily_goal_minutes: number; weekly_goal_minutes: number; default_timer_minutes: number; timer_presets: number[]; alarm_enabled: boolean; alarm_volume: number; alarm_sound: string; notification_enabled: boolean; theme: string; updated_at: string },
        { user_id: string; student_name?: string; daily_goal_minutes?: number; weekly_goal_minutes?: number; default_timer_minutes?: number; timer_presets?: number[]; alarm_enabled?: boolean; alarm_volume?: number; alarm_sound?: string; notification_enabled?: boolean; theme?: string }
      >;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
