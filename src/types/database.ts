// Auto-generated types from Supabase schema — full ASCEND database

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          username: string | null;
          full_name: string | null;
          avatar_url: string | null;
          timezone: string;
          coaching_tone: 'blunt' | 'balanced' | 'gentle';
          notification_preferences: Json;
          onboarding_completed: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          username?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
          timezone?: string;
          coaching_tone?: 'blunt' | 'balanced' | 'gentle';
          notification_preferences?: Json;
          onboarding_completed?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          username?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
          timezone?: string;
          coaching_tone?: 'blunt' | 'balanced' | 'gentle';
          notification_preferences?: Json;
          onboarding_completed?: boolean;
          updated_at?: string;
        };
      };
      goals: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          description: string | null;
          category: string;
          color: string;
          icon: string;
          target_date: string | null;
          status: 'active' | 'completed' | 'paused' | 'archived';
          progress_pct: number;
          ai_generated_plan: Json | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          description?: string | null;
          category?: string;
          color?: string;
          icon?: string;
          target_date?: string | null;
          status?: 'active' | 'completed' | 'paused' | 'archived';
          progress_pct?: number;
          ai_generated_plan?: Json | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          description?: string | null;
          category?: string;
          color?: string;
          icon?: string;
          target_date?: string | null;
          status?: 'active' | 'completed' | 'paused' | 'archived';
          progress_pct?: number;
          ai_generated_plan?: Json | null;
          updated_at?: string;
        };
      };
      tasks: {
        Row: {
          id: string;
          user_id: string;
          goal_id: string;
          title: string;
          description: string | null;
          scheduled_date: string;
          scheduled_time: string | null;
          duration_minutes: number;
          recurrence: 'once' | 'daily' | 'weekdays' | 'weekly' | 'custom';
          recurrence_config: Json | null;
          status: 'pending' | 'completed' | 'skipped' | 'missed';
          skip_reason: string | null;
          completed_at: string | null;
          points_earned: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          goal_id: string;
          title: string;
          description?: string | null;
          scheduled_date: string;
          scheduled_time?: string | null;
          duration_minutes?: number;
          recurrence?: 'once' | 'daily' | 'weekdays' | 'weekly' | 'custom';
          recurrence_config?: Json | null;
          status?: 'pending' | 'completed' | 'skipped' | 'missed';
          skip_reason?: string | null;
          completed_at?: string | null;
          points_earned?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          description?: string | null;
          scheduled_date?: string;
          scheduled_time?: string | null;
          duration_minutes?: number;
          recurrence?: 'once' | 'daily' | 'weekdays' | 'weekly' | 'custom';
          recurrence_config?: Json | null;
          status?: 'pending' | 'completed' | 'skipped' | 'missed';
          skip_reason?: string | null;
          completed_at?: string | null;
          points_earned?: number;
          updated_at?: string;
        };
      };
      user_stats: {
        Row: {
          user_id: string;
          total_points: number;
          current_level: number;
          current_streak: number;
          longest_streak: number;
          tasks_completed: number;
          tasks_total: number;
          weekly_points: number;
          last_active_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          total_points?: number;
          current_level?: number;
          current_streak?: number;
          longest_streak?: number;
          tasks_completed?: number;
          tasks_total?: number;
          weekly_points?: number;
          last_active_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          total_points?: number;
          current_level?: number;
          current_streak?: number;
          longest_streak?: number;
          tasks_completed?: number;
          tasks_total?: number;
          weekly_points?: number;
          last_active_date?: string | null;
          updated_at?: string;
        };
      };
      badges: {
        Row: {
          id: string;
          name: string;
          description: string;
          icon: string;
          category: string;
          requirement: Json;
          points_value: number;
          rarity: string;
        };
        Insert: {
          id?: string;
          name: string;
          description: string;
          icon: string;
          category: string;
          requirement: Json;
          points_value: number;
          rarity: string;
        };
        Update: {
          name?: string;
          description?: string;
          icon?: string;
          category?: string;
          requirement?: Json;
          points_value?: number;
          rarity?: string;
        };
      };
      user_badges: {
        Row: {
          id: string;
          user_id: string;
          badge_id: string;
          earned_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          badge_id: string;
          earned_at?: string;
        };
        Update: {
          earned_at?: string;
        };
      };
      coach_messages: {
        Row: {
          id: string;
          user_id: string;
          role: string;
          content: string;
          context: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          role: string;
          content: string;
          context?: Json | null;
          created_at?: string;
        };
        Update: {
          content?: string;
          context?: Json | null;
        };
      };
      summaries: {
        Row: {
          id: string;
          user_id: string;
          type: string;
          period_start: string;
          period_end: string;
          content: string;
          stats: Json | null;
          suggestions: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          type: string;
          period_start: string;
          period_end: string;
          content: string;
          stats?: Json | null;
          suggestions?: Json | null;
          created_at?: string;
        };
        Update: {
          content?: string;
          stats?: Json | null;
          suggestions?: Json | null;
        };
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          type: string;
          title: string;
          body: string;
          data: Json | null;
          read: boolean;
          push_sent: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          type: string;
          title: string;
          body: string;
          data?: Json | null;
          read?: boolean;
          push_sent?: boolean;
          created_at?: string;
        };
        Update: {
          read?: boolean;
          push_sent?: boolean;
        };
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          subscription: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          subscription: Json;
          created_at?: string;
        };
        Update: {
          subscription?: Json;
        };
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
  };
}
