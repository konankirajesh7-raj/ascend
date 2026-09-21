-- Migration: 001_initial_schema
-- Description: Create initial tables, functions, triggers, and RLS policies for ASCEND

-- 1. Enable pgcrypto for UUID generation (if not already enabled)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. Create functions that we need in triggers

-- Function to automatically update the 'updated_at' column
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 3. Create Tables

-- PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE,
  full_name TEXT,
  avatar_url TEXT,
  coaching_tone TEXT DEFAULT 'balanced' CHECK (coaching_tone IN ('blunt', 'balanced', 'gentle')),
  timezone TEXT DEFAULT 'UTC',
  notification_preferences JSONB DEFAULT '{
    "push": true,
    "email": false,
    "nudge_frequency": "normal",
    "quiet_hours_start": "22:00",
    "quiet_hours_end": "07:00"
  }'::jsonb,
  onboarding_completed BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER update_profiles_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- GOALS
CREATE TABLE IF NOT EXISTS public.goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT DEFAULT 'general',
  color TEXT DEFAULT '#A855F7',
  icon TEXT DEFAULT 'target',
  target_date DATE,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned', 'paused')),
  progress_pct INTEGER DEFAULT 0 CHECK (progress_pct >= 0 AND progress_pct <= 100),
  ai_generated_plan JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER update_goals_updated_at
BEFORE UPDATE ON public.goals
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- TASKS
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_id UUID NOT NULL REFERENCES public.goals(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  scheduled_date DATE NOT NULL,
  scheduled_time TIME,
  duration_minutes INTEGER DEFAULT 30,
  recurrence TEXT DEFAULT 'once' CHECK (recurrence IN ('once', 'daily', 'weekdays', 'weekly', 'custom')),
  recurrence_config JSONB,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'skipped', 'missed')),
  skip_reason TEXT,
  completed_at TIMESTAMPTZ,
  points_earned INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER update_tasks_updated_at
BEFORE UPDATE ON public.tasks
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- USER STATS
CREATE TABLE IF NOT EXISTS public.user_stats (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  total_points INTEGER DEFAULT 0,
  current_level INTEGER DEFAULT 1,
  current_streak INTEGER DEFAULT 0,
  longest_streak INTEGER DEFAULT 0,
  tasks_completed INTEGER DEFAULT 0,
  tasks_total INTEGER DEFAULT 0,
  weekly_points INTEGER DEFAULT 0,
  last_active_date DATE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER update_user_stats_updated_at
BEFORE UPDATE ON public.user_stats
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- BADGES
CREATE TABLE IF NOT EXISTS public.badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  icon TEXT NOT NULL,
  category TEXT NOT NULL,
  requirement JSONB NOT NULL,
  points_value INTEGER DEFAULT 0,
  rarity TEXT DEFAULT 'Common' CHECK (rarity IN ('Common', 'Rare', 'Epic', 'Legendary')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- USER BADGES
CREATE TABLE IF NOT EXISTS public.user_badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  badge_id UUID NOT NULL REFERENCES public.badges(id) ON DELETE CASCADE,
  earned_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, badge_id)
);

-- COACH MESSAGES
CREATE TABLE IF NOT EXISTS public.coach_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  context JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- SUMMARIES
CREATE TABLE IF NOT EXISTS public.summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('daily', 'weekly')),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  content TEXT NOT NULL,
  stats JSONB,
  suggestions JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  data JSONB,
  read BOOLEAN DEFAULT false,
  push_sent BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- PUSH SUBSCRIPTIONS
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subscription JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TRIGGER update_push_subscriptions_updated_at
BEFORE UPDATE ON public.push_subscriptions
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 4. Triggers & Functions for Auth and Stats

-- Auto-create profile on auth.users insert
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, username, full_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'username',
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name'
    ),
    NEW.raw_user_meta_data->>'avatar_url'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Auto-create user_stats on profiles insert
CREATE OR REPLACE FUNCTION public.handle_new_user_stats()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.user_stats (user_id)
  VALUES (NEW.id);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_profile_created
AFTER INSERT ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_stats();

-- Business Logic Functions

-- Calculate points with streak multiplier
CREATE OR REPLACE FUNCTION public.calculate_points(base_points INTEGER, current_streak INTEGER)
RETURNS INTEGER AS $$
DECLARE
  multiplier NUMERIC := 1.0;
BEGIN
  IF current_streak >= 30 THEN
    multiplier := 2.0;
  ELSIF current_streak >= 14 THEN
    multiplier := 1.5;
  ELSIF current_streak >= 7 THEN
    multiplier := 1.25;
  ELSIF current_streak >= 3 THEN
    multiplier := 1.1;
  END IF;
  
  RETURN ROUND(base_points * multiplier);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

CREATE OR REPLACE FUNCTION public.calculate_user_points(p_user_id UUID)
RETURNS INTEGER AS $$
DECLARE total INTEGER;
BEGIN
  SELECT COALESCE(SUM(points_earned), 0) INTO total
  FROM public.tasks
  WHERE user_id = p_user_id AND status = 'completed';
  RETURN total;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.update_streak(p_user_id UUID)
RETURNS INTEGER AS $$
DECLARE streak INTEGER := 0;
  day DATE;
BEGIN
  FOR day IN
    SELECT DISTINCT scheduled_date FROM public.tasks
    WHERE user_id = p_user_id AND status = 'completed'
    ORDER BY scheduled_date DESC
  LOOP
    IF day = CURRENT_DATE - streak THEN
      streak := streak + 1;
    ELSE
      EXIT;
    END IF;
  END LOOP;
  UPDATE public.user_stats
    SET current_streak = streak,
        longest_streak = GREATEST(longest_streak, streak),
        last_active_date = CASE WHEN streak > 0 THEN CURRENT_DATE ELSE last_active_date END
    WHERE user_id = p_user_id;
  RETURN streak;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.check_badges(p_user_id UUID)
RETURNS VOID AS $$
BEGIN
  INSERT INTO public.user_badges (user_id, badge_id)
  SELECT p_user_id, b.id
  FROM public.badges b
  WHERE (b.requirement->>'type' = 'tasks_completed'
    AND (SELECT COUNT(*) FROM public.tasks WHERE user_id = p_user_id AND status = 'completed')
      >= (b.requirement->>'count')::INTEGER)
  ON CONFLICT (user_id, badge_id) DO NOTHING;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Update goal progress when a task is completed/uncompleted
CREATE OR REPLACE FUNCTION public.update_goal_progress()
RETURNS TRIGGER AS $$
DECLARE
  total_tasks INTEGER;
  completed_tasks INTEGER;
  new_progress INTEGER;
BEGIN
  -- We only care about tasks associated with a goal
  IF NEW.goal_id IS NOT NULL THEN
    SELECT COUNT(*) INTO total_tasks FROM public.tasks WHERE goal_id = NEW.goal_id AND status != 'skipped';
    SELECT COUNT(*) INTO completed_tasks FROM public.tasks WHERE goal_id = NEW.goal_id AND status = 'completed';
    
    IF total_tasks > 0 THEN
      new_progress := ROUND((completed_tasks::NUMERIC / total_tasks::NUMERIC) * 100);
    ELSE
      new_progress := 0;
    END IF;
    
    UPDATE public.goals SET progress_pct = new_progress WHERE id = NEW.goal_id;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER on_task_status_change
AFTER UPDATE OF status ON public.tasks
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.update_goal_progress();

-- 5. Indexes

CREATE INDEX IF NOT EXISTS idx_tasks_user_date ON public.tasks(user_id, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_tasks_goal ON public.tasks(goal_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.tasks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_goals_user_status ON public.goals(user_id, status);
CREATE INDEX IF NOT EXISTS idx_coach_messages_user ON public.coach_messages(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_summaries_user_type ON public.summaries(user_id, type, period_start);

-- 6. Row Level Security (RLS) Policies

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coach_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY "Users can read own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- Goals
CREATE POLICY "Users can CRUD own goals" ON public.goals FOR ALL USING (auth.uid() = user_id);

-- Tasks
CREATE POLICY "Users can CRUD own tasks" ON public.tasks FOR ALL USING (auth.uid() = user_id);

-- User Stats
CREATE POLICY "Users can read own stats" ON public.user_stats FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can update own stats" ON public.user_stats FOR UPDATE USING (auth.uid() = user_id);

-- Badges (Public Read, No User Write)
CREATE POLICY "Anyone can read badges" ON public.badges FOR SELECT USING (true);

-- User Badges
CREATE POLICY "Users can read own earned badges" ON public.user_badges FOR SELECT USING (auth.uid() = user_id);

-- Coach Messages
CREATE POLICY "Users can CRUD own coach messages" ON public.coach_messages FOR ALL USING (auth.uid() = user_id);

-- Summaries
CREATE POLICY "Users can CRUD own summaries" ON public.summaries FOR ALL USING (auth.uid() = user_id);

-- Notifications
CREATE POLICY "Users can CRUD own notifications" ON public.notifications FOR ALL USING (auth.uid() = user_id);

-- Push Subscriptions
CREATE POLICY "Users can CRUD own push subscriptions" ON public.push_subscriptions FOR ALL USING (auth.uid() = user_id);


-- 7. Seed Data (Badges)
INSERT INTO public.badges (name, description, icon, category, requirement, points_value, rarity) VALUES
('First Step', 'Complete your first task', '👣', 'milestone', '{"type": "tasks_completed", "count": 1}', 10, 'Common'),
('First Flame', 'Maintain a 3-day streak', '🔥', 'streak', '{"type": "streak", "days": 3}', 25, 'Common'),
('Goal Setter', 'Create your first goal', '🎯', 'milestone', '{"type": "goals_created", "count": 1}', 10, 'Common'),
('Week Warrior', 'Maintain a 7-day streak', '⚡', 'streak', '{"type": "streak", "days": 7}', 50, 'Rare'),
('Perfect Day', 'Complete 100% of tasks in a single day', '⭐', 'consistency', '{"type": "daily_completion", "pct": 100}', 30, 'Common'),
('Perfect Week', 'Complete 100% of tasks for a full week', '🌟', 'consistency', '{"type": "weekly_completion", "pct": 100}', 100, 'Epic'),
('Goal Getter', 'Complete your first goal', '🏆', 'completion', '{"type": "goals_completed", "count": 1}', 75, 'Rare'),
('Comeback Kid', 'Resume completing tasks after a 3+ day break', '💪', 'comeback', '{"type": "comeback", "break_days": 3}', 50, 'Rare'),
('Fortnight Fire', 'Maintain a 14-day streak', '🔥🔥', 'streak', '{"type": "streak", "days": 14}', 100, 'Epic'),
('Month Master', 'Maintain a 30-day streak', '👑', 'streak', '{"type": "streak", "days": 30}', 200, 'Legendary'),
('Five-Goal Club', 'Complete 5 goals', '🖐️', 'milestone', '{"type": "goals_completed", "count": 5}', 150, 'Epic'),
('Night Owl', 'Complete a task after 10 PM', '🦉', 'special', '{"type": "time_of_day", "after": "22:00"}', 15, 'Common'),
('Early Bird', 'Complete a task before 7 AM', '🐦', 'special', '{"type": "time_of_day", "before": "07:00"}', 15, 'Common'),
('Consistency King', 'Maintain 70%+ completion rate for 4 weeks', '📈', 'consistency', '{"type": "consistency", "weeks": 4, "pct": 70}', 250, 'Legendary'),
('The Ascended', 'Reach Level 10', '✨', 'milestone', '{"type": "level_reached", "level": 10}', 500, 'Legendary')
ON CONFLICT (name) DO NOTHING;
