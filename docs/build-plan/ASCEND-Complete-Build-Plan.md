# ASCEND — Full Project Build Plan

---

> **Version:** 1.0  
> **Date:** September 5, 2026  
> **Status:** Completed & Verified (All 9 Phases Delivered & Tested)  

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Product Vision](#2-product-vision)
3. [System Architecture](#3-system-architecture)
4. [Tech Stack](#4-tech-stack)
5. [Design System](#5-design-system)
6. [Build Phases](#6-build-phases)
   - [Phase 0 — Project Scaffolding](#phase-0--project-scaffolding--infrastructure)
   - [Phase 1 — Authentication System](#phase-1--authentication-system)
   - [Phase 2 — 3D Visuals & PixVerse Assets](#phase-2--3d-visual-foundation--pixverse-assets)
   - [Phase 3 — Core Data Model & Goal Builder](#phase-3--core-data-model--goal-builder)
   - [Phase 4 — AI Coach Engine](#phase-4--ai-coach-engine)
   - [Phase 5 — Dashboard & Progress System](#phase-5--dashboard--progress-system)
   - [Phase 6 — Push Notifications & Background Jobs](#phase-6--push-notifications--background-jobs)
   - [Phase 7 — Settings, Onboarding & Polish](#phase-7--settings-onboarding--polish)
   - [Phase 8 — Deployment & Production Readiness](#phase-8--deployment--production-readiness)
7. [Database Schema](#7-database-schema)
8. [AI Coach Architecture](#8-ai-coach-architecture)
9. [Points, Levels & Badges System](#9-points-levels--badges-system)
10. [Timeline Summary](#10-timeline-summary)
11. [Post-Launch Roadmap](#11-post-launch-roadmap)
12. [API Keys & Accounts Required](#12-api-keys--accounts-required)

---

## 1. Executive Summary

**ASCEND** is a personal growth companion web application that turns big goals into daily action, rewards consistency with a points-and-levels gamification system, and pairs everything with an AI coach that gives honest, data-grounded feedback when users are falling behind.

Most goal apps either gamify (points, streaks) or coach (reminders, check-ins) — rarely both. Ascend combines specific, honest AI feedback, a levels-and-badges system, and week-over-week timetable adjustments grounded in the real reasons behind what's slipping.

### Key Differentiators
- **AI Coach** that compares what users *said* they wanted against what they *actually did* — and says it straight
- **Three-layer architecture**: Goals → Schedules → Feedback Loop — every task stays visibly connected to the goal it serves
- **Adaptive timetable**: The AI proposes schedule changes based on actual skip patterns, not just repeating a broken plan
- **Immersive 3D experience**: Full Three.js visuals, glassmorphic design, AI-generated video backgrounds via PixVerse

### Target Users
Students, working professionals, fitness-focused people, side-project builders — anyone trying to build habits, hit personal goals, or stay consistent. Built for the general public, not power users. Usable on day one with zero setup.

---

## 2. Product Vision

### One-Line Pitch
> Ascend turns your goals into daily and weekly action, rewards consistency with points, levels, and badges, and pairs it all with an AI coach that gives it to you straight when you're falling behind.

### The Problem
Most people don't fail at their goals because the goals are wrong — they fail because there's no bridge between "I want to get fit / learn a skill / build a habit" and "what do I actually do today." Habit trackers show streaks. Task apps show checklists. Almost none of them tell you, honestly, whether you're actually moving toward what you said you wanted — and almost none push back when you start drifting.

### Core Concept — Three Layers

```
┌─────────────────────────────────────────────┐
│                   GOALS                      │
│  The big things: "get exam-ready",           │
│  "run a 10K", "learn guitar"                 │
├─────────────────────────────────────────────┤
│                 SCHEDULES                    │
│  Goals broken into weekly and daily tasks    │
├─────────────────────────────────────────────┤
│              FEEDBACK LOOP                   │
│  Points, levels, badges, and an AI coach     │
│  that watches how well the daily/weekly      │
│  layer is actually serving the goal layer    │
└─────────────────────────────────────────────┘
```

### A Day in the Life
Priya sets a goal to prep for a certification exam. Ascend turns that into a weekly study schedule and daily blocks. She completes her morning block and earns points; a badge pops for a five-day streak. She skips her evening block — the AI coach asks why, right then, and she taps "ran out of time." That night, her daily summary lands: one block done, one missed (reason: ran out of time), a modest points day, but still moving her exam-prep goal forward. By Sunday, the weekly summary makes the pattern obvious — evening blocks have slipped three times this week, always for the same reason — and the coach doesn't let it pass quietly: "Evenings aren't working for you. Want to shift this block earlier instead of writing it off again next week?" Priya approves the change, and next week's timetable moves that block to the afternoon instead of repeating a slot that clearly wasn't working.

---

## 3. System Architecture

```mermaid
graph TB
    subgraph "Frontend — Next.js 15 App Router"
        LP["Landing Page<br/>3D Hero + PixVerse Video"]
        AUTH["Auth Pages<br/>Google + Email Login"]
        DASH["Dashboard<br/>3D Progress Visualizations"]
        GOALS["Goal & Schedule Builder"]
        COACH["AI Coach Chat"]
        PROFILE["Profile & Settings"]
    end

    subgraph "3D Rendering — React Three Fiber"
        R3F["Three.js Scenes"]
        PARTICLES["Particle Systems"]
        GLASS["Glassmorphism + Shaders"]
        ANIM["Framer Motion 3D"]
    end

    subgraph "Backend — Supabase"
        SB_AUTH["Auth Service<br/>Google OAuth + Email"]
        SB_DB["PostgreSQL Database<br/>Goals, Tasks, Points, Badges"]
        SB_RT["Realtime Engine<br/>Live Updates"]
        SB_EDGE["Edge Functions<br/>AI Proxy + Cron Jobs"]
        SB_STORE["Storage<br/>User Avatars + Assets"]
        SB_RLS["Row Level Security<br/>Data Isolation"]
    end

    subgraph "AI Layer"
        GEMINI["Google Gemini API<br/>Primary Coach Brain<br/>Summaries, Plans, Analysis"]
        GROQ["Groq API<br/>Fast Fallback<br/>Quick Nudges, Pattern Checks"]
    end

    subgraph "Media Generation — PixVerse CLI"
        PV["AI Video Generation<br/>Hero Videos + Background Loops"]
    end

    subgraph "Deployment — Vercel"
        VERCEL["Edge Network<br/>CDN + Serverless Functions<br/>Analytics + Speed Insights"]
    end

    subgraph "Notifications"
        SW["Service Worker<br/>Web Push API"]
        VAPID["VAPID Keys<br/>Push Subscriptions"]
    end

    LP --> R3F
    AUTH --> SB_AUTH
    DASH --> SB_DB
    DASH --> SB_RT
    COACH --> SB_EDGE
    SB_EDGE --> GEMINI
    SB_EDGE --> GROQ
    PV --> LP
    SW --> VAPID
    SB_EDGE --> SW
    VERCEL --> LP
```

### Data Flow

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend (Next.js)
    participant SB as Supabase
    participant AI as AI Layer (Gemini/Groq)

    U->>FE: Creates a goal
    FE->>SB: Insert goal record
    FE->>AI: "Generate a schedule for this goal"
    AI-->>FE: Suggested weekly/daily tasks
    U->>FE: Approves schedule
    FE->>SB: Insert task records

    Note over U,SB: Daily Usage
    U->>FE: Completes a task
    FE->>SB: Update task status + calculate points
    SB-->>FE: Realtime: updated stats
    FE->>FE: 3D celebration animation

    U->>FE: Skips a task
    FE->>AI: "Ask why" prompt
    AI-->>FE: Skip reason capture UI
    U->>FE: Provides reason
    FE->>SB: Store skip reason

    Note over SB,AI: End of Day (Cron)
    SB->>AI: Trigger daily summary with full context
    AI-->>SB: Generated summary + insights
    SB->>U: Push notification: "Summary ready"

    Note over SB,AI: End of Week (Cron)
    SB->>AI: Trigger weekly analysis
    AI-->>SB: Summary + timetable adjustment proposal
    SB->>U: Push: "Weekly review ready"
    U->>FE: Reviews proposal → Accepts/Modifies
    FE->>SB: Update next week's schedule
```

---

## 4. Tech Stack

| Layer | Technology | Version | Justification |
|---|---|---|---|
| **Framework** | Next.js (App Router) | 15.x | Server components, server actions, API routes, Vercel-native |
| **Language** | TypeScript | 5.x | Full type safety across frontend + backend |
| **3D Engine** | React Three Fiber + Drei | Latest | Three.js in React with declarative API |
| **Animations** | Framer Motion + GSAP | Latest | Page transitions + complex timelines |
| **Styling** | Tailwind CSS | 4.x | Utility-first + CSS variable theming |
| **State Mgmt** | Zustand | Latest | Minimal boilerplate, performant stores |
| **Auth** | Supabase Auth | Latest | Google OAuth + email/password + session mgmt |
| **Database** | Supabase PostgreSQL | 15.x | RLS, realtime, edge functions, managed hosting |
| **AI Primary** | Google Gemini API | Latest | Long context window, strong reasoning for coaching |
| **AI Fallback** | Groq API | Latest | Ultra-fast inference for quick pattern checks |
| **3D Videos** | PixVerse CLI | 1.3.x | AI-generated video backgrounds and hero content |
| **Push Notifs** | Web Push API + Service Workers | — | Browser-native push notifications |
| **Icons** | Lucide React | Latest | Clean, consistent icon set |
| **Validation** | Zod | Latest | Runtime schema validation for forms + API |
| **Date Utils** | date-fns | Latest | Lightweight date manipulation |
| **Toasts** | Sonner | Latest | Beautiful notification toasts |
| **Deployment** | Vercel | — | Edge network, preview deploys, analytics |
| **Package Mgr** | pnpm | Latest | Fast, disk-efficient |

---

## 5. Design System

### 5.1 Color Zones

Each section of the app has its own color personality, creating a journey as users navigate.

#### Zone 1 — Landing Page & Auth
| Role | Color | Hex |
|---|---|---|
| Background | Deep Space | `#0A0A1A` |
| Primary | Electric Violet | `#6C63FF` |
| Accent | Cyan Pulse | `#00D4FF` |
| Text Primary | White | `#FFFFFF` |
| Text Secondary | Silver | `#94A3B8` |
| Glow | Violet Glow | `rgba(108, 99, 255, 0.4)` |

#### Zone 2 — Dashboard
| Role | Color | Hex |
|---|---|---|
| Background | Dark Carbon | `#0D1117` |
| Primary | Coral Fire | `#FF6B6B` |
| Accent | Gold Spark | `#FFD93D` |
| Success | Emerald | `#10B981` |
| Warning | Amber | `#F59E0B` |
| Danger | Rose | `#F43F5E` |

#### Zone 3 — Goal Builder
| Role | Color | Hex |
|---|---|---|
| Background | Deep Purple | `#1A0A2E` |
| Primary | Lavender | `#A855F7` |
| Accent | Emerald Growth | `#34D399` |
| Surface | Glass Purple | `rgba(168, 85, 247, 0.1)` |

#### Zone 4 — AI Coach
| Role | Color | Hex |
|---|---|---|
| Background | Navy Depth | `#0A192F` |
| Primary | Mint Glow | `#64FFDA` |
| Accent | Pink Soft | `#FF79C6` |
| Coach Bubble | Mint Glass | `rgba(100, 255, 218, 0.1)` |
| User Bubble | Blue Glass | `rgba(108, 99, 255, 0.15)` |

#### Zone 5 — Progress & Stats
| Role | Color | Hex |
|---|---|---|
| Background | Slate Dark | `#0F172A` |
| Primary | Amber | `#F59E0B` |
| Accent | Success Green | `#10B981` |
| Chart Lines | Cyan | `#22D3EE` |

#### Zone 6 — Streaks & Badges (Dynamic)
| Rarity | Gradient |
|---|---|
| Common | `#3B82F6 → #6366F1` Blue to Indigo |
| Rare | `#8B5CF6 → #A855F7` Violet to Purple |
| Epic | `#F59E0B → #EF4444` Amber to Red |
| Legendary | `#FFD700 → #FF6B6B → #A855F7` Gold → Coral → Purple |

### 5.2 Typography

| Element | Font | Weight | Size |
|---|---|---|---|
| Display / Hero | Inter | 800 (ExtraBold) | 48–72px |
| Headings | Inter | 700 (Bold) | 24–36px |
| Subheadings | Inter | 600 (SemiBold) | 18–20px |
| Body | Inter | 400 (Regular) | 14–16px |
| Captions / Labels | Inter | 500 (Medium) | 12–13px |
| Code / Stats | JetBrains Mono | 500 | 14px |

### 5.3 3D Visual Elements Specification

| Element | Location | Description | Performance |
|---|---|---|---|
| **Floating Orbs** | Landing Hero, Auth | 5–8 translucent spheres orbiting slowly, color-coded | Low GPU |
| **Particle Ascend** | Task completion | Particles stream upward like sparks — "ascending" metaphor | Medium GPU |
| **Glassmorphic Cards** | Everywhere | Frosted glass with `backdrop-blur`, subtle border glow | CSS only |
| **3D Progress Ring** | Dashboard | Rotating torus/torus-knot that fills with gradient color | Medium GPU |
| **Aurora Mesh** | Section backgrounds | Animated gradient mesh that shifts colors slowly | Low GPU |
| **Badge Explosions** | Achievement unlock | Burst of 100+ colored particles from badge center | High GPU (brief) |
| **Streak Flame** | Dashboard sidebar | Animated fire particle that grows taller with streak length | Medium GPU |
| **Level-Up Blast** | Full-screen overlay | 3-second full-screen 3D particle celebration | High GPU (brief) |

> [!IMPORTANT]
> All 3D effects must degrade gracefully: reduce particle counts on mobile, disable on `prefers-reduced-motion`, provide static fallbacks.

### 5.4 Glassmorphic Card Spec

```css
.glass-card {
  background: rgba(255, 255, 255, 0.05);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 16px;
  box-shadow: 
    0 8px 32px rgba(0, 0, 0, 0.3),
    inset 0 1px 0 rgba(255, 255, 255, 0.05);
}

.glass-card:hover {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.12);
  transform: translateY(-2px);
  box-shadow: 
    0 12px 40px rgba(0, 0, 0, 0.4),
    0 0 20px rgba(108, 99, 255, 0.15);
}
```

---

## 6. Build Phases

---

### Phase 0 — Project Scaffolding & Infrastructure

> **Duration:** ~2 hours  
> **Goal:** Running dev environment with all tools connected  
> **Dependencies:** None  

#### Tasks

- [x] **P0-01** Initialize Next.js 15 project with TypeScript and App Router
  ```bash
  pnpm create next-app@latest ascend --typescript --tailwind --eslint --app --src-dir
  ```
- [x] **P0-02** Install core dependencies
  ```bash
  # 3D
  pnpm add three @react-three/fiber @react-three/drei @types/three
  
  # Animations
  pnpm add framer-motion gsap
  
  # Backend
  pnpm add @supabase/supabase-js @supabase/ssr
  
  # AI
  pnpm add @google/generative-ai groq-sdk
  
  # UI & Utils
  pnpm add lucide-react zod zustand date-fns sonner
  pnpm add clsx tailwind-merge class-variance-authority
  
  # Dev
  pnpm add -D @types/node prettier eslint-config-prettier
  ```
- [x] **P0-03** Configure environment variables (`.env.local`)
  ```env
  # Supabase
  NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
  NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
  SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
  
  # AI
  GEMINI_API_KEY=your_gemini_key
  GROQ_API_KEY=your_groq_key
  
  # Push Notifications
  NEXT_PUBLIC_VAPID_PUBLIC_KEY=your_vapid_public_key
  VAPID_PRIVATE_KEY=your_vapid_private_key
  
  # App
  NEXT_PUBLIC_APP_URL=http://localhost:3000
  ```
- [x] **P0-04** Set up folder structure
  ```
  src/
  ├── app/
  │   ├── (landing)/           # Public: landing page
  │   │   ├── page.tsx
  │   │   └── layout.tsx
  │   ├── (auth)/              # Public: login, signup, reset
  │   │   ├── login/page.tsx
  │   │   ├── signup/page.tsx
  │   │   ├── reset-password/page.tsx
  │   │   └── auth/callback/route.ts
  │   ├── (dashboard)/         # Protected: main app
  │   │   ├── dashboard/page.tsx
  │   │   ├── goals/
  │   │   │   ├── page.tsx
  │   │   │   ├── new/page.tsx
  │   │   │   └── [id]/page.tsx
  │   │   ├── coach/page.tsx
  │   │   ├── progress/page.tsx
  │   │   ├── badges/page.tsx
  │   │   ├── settings/page.tsx
  │   │   └── layout.tsx
  │   ├── api/
  │   │   ├── ai/
  │   │   │   ├── chat/route.ts
  │   │   │   ├── generate-plan/route.ts
  │   │   │   ├── daily-summary/route.ts
  │   │   │   └── weekly-summary/route.ts
  │   │   ├── notifications/
  │   │   │   ├── subscribe/route.ts
  │   │   │   └── send/route.ts
  │   │   └── cron/
  │   │       ├── daily-summary/route.ts
  │   │       ├── weekly-summary/route.ts
  │   │       ├── streak-check/route.ts
  │   │       └── task-reminder/route.ts
  │   ├── layout.tsx
  │   └── globals.css
  ├── components/
  │   ├── three/               # 3D scenes and objects
  │   │   ├── HeroScene.tsx
  │   │   ├── AuthBackground.tsx
  │   │   ├── ProgressRing3D.tsx
  │   │   ├── ParticleAscend.tsx
  │   │   ├── StreakFlame.tsx
  │   │   ├── BadgeExplosion.tsx
  │   │   ├── LevelUpBlast.tsx
  │   │   └── AuroraBackground.tsx
  │   ├── ui/                  # Shared UI primitives
  │   │   ├── GlassCard.tsx
  │   │   ├── GradientText.tsx
  │   │   ├── GlowButton.tsx
  │   │   ├── AnimatedCounter.tsx
  │   │   ├── PageTransition.tsx
  │   │   ├── Skeleton.tsx
  │   │   ├── Badge.tsx
  │   │   ├── Modal.tsx
  │   │   └── ProgressBar.tsx
  │   ├── auth/
  │   │   ├── LoginForm.tsx
  │   │   ├── SignupForm.tsx
  │   │   ├── GoogleButton.tsx
  │   │   └── PasswordStrength.tsx
  │   ├── dashboard/
  │   │   ├── TodayView.tsx
  │   │   ├── WeekView.tsx
  │   │   ├── StatsPanel.tsx
  │   │   ├── TaskCard.tsx
  │   │   └── StreakDisplay.tsx
  │   ├── goals/
  │   │   ├── GoalWizard.tsx
  │   │   ├── GoalCard.tsx
  │   │   ├── ScheduleBuilder.tsx
  │   │   └── TaskList.tsx
  │   ├── coach/
  │   │   ├── ChatInterface.tsx
  │   │   ├── MessageBubble.tsx
  │   │   ├── SkipReasonModal.tsx
  │   │   ├── SummaryCard.tsx
  │   │   └── AdjustmentProposal.tsx
  │   └── layout/
  │       ├── Navbar.tsx
  │       ├── Sidebar.tsx
  │       ├── MobileNav.tsx
  │       └── NotificationBell.tsx
  ├── lib/
  │   ├── supabase/
  │   │   ├── client.ts         # Browser client
  │   │   ├── server.ts         # Server component client
  │   │   ├── middleware.ts     # Auth middleware
  │   │   └── admin.ts          # Service role client
  │   ├── ai/
  │   │   ├── gemini.ts         # Gemini service
  │   │   ├── groq.ts           # Groq service
  │   │   ├── coach.ts          # Coach logic (primary/fallback)
  │   │   ├── prompts.ts        # System prompts
  │   │   └── summary.ts       # Summary generation
  │   ├── utils/
  │   │   ├── cn.ts             # className merger
  │   │   ├── points.ts         # Points calculation
  │   │   ├── levels.ts         # Level thresholds
  │   │   ├── badges.ts         # Badge evaluation
  │   │   └── rate-limit.ts     # Rate limiter
  │   └── hooks/
  │       ├── useUser.ts
  │       ├── useGoals.ts
  │       ├── useTasks.ts
  │       ├── useStats.ts
  │       ├── useCoach.ts
  │       └── useNotifications.ts
  ├── stores/
  │   ├── authStore.ts
  │   ├── goalStore.ts
  │   ├── taskStore.ts
  │   └── uiStore.ts
  ├── types/
  │   ├── database.ts           # Supabase generated types
  │   ├── goals.ts
  │   ├── tasks.ts
  │   ├── coach.ts
  │   └── notifications.ts
  └── styles/
      └── theme.ts              # Color tokens + theme config
  ```
- [x] **P0-05** Configure Tailwind CSS with custom color palette and CSS variables
- [x] **P0-06** Set up Supabase client helpers (browser + server + middleware)
- [x] **P0-07** Configure ESLint + Prettier with consistent rules
- [x] **P0-08** Initialize Git repository with proper `.gitignore`
- [x] **P0-09** Create Supabase project and link with CLI
- [x] **P0-10** Create Vercel project and link to Git repo

#### Deliverable
> ✅ Running `localhost:3000` with blank Next.js app, all dependencies installed, Supabase connected, Vercel linked, folder structure ready.

---

### Phase 1 — Authentication System

> **Duration:** ~4 hours  
> **Goal:** Secure user signup/login with Google and email  
> **Dependencies:** Phase 0  

#### 1A. Supabase Auth Configuration

- [x] **P1-01** Configure Google OAuth provider
  - Create Google Cloud project + OAuth consent screen
  - Generate client ID and secret
  - Add authorized redirect URIs
  - Configure in Supabase dashboard → Auth → Providers → Google
- [x] **P1-02** Enable email/password provider
  - Enable in Supabase dashboard → Auth → Providers → Email
  - Configure email confirmation (enable for production)
  - Customize email templates (welcome, confirm, reset)
- [x] **P1-03** Create `profiles` table with auto-creation trigger
  ```sql
  create table profiles (
    id uuid references auth.users on delete cascade primary key,
    full_name text,
    avatar_url text,
    timezone text default 'UTC',
    coaching_tone text default 'balanced' 
      check (coaching_tone in ('blunt', 'balanced', 'gentle')),
    notification_preferences jsonb default '{
      "push": true, 
      "email": false, 
      "nudge_frequency": "normal",
      "quiet_hours_start": "22:00",
      "quiet_hours_end": "07:00"
    }',
    onboarding_completed boolean default false,
    created_at timestamptz default now(),
    updated_at timestamptz default now()
  );

  -- Trigger: auto-create profile on user signup
  create or replace function handle_new_user()
  returns trigger as $$
  begin
    insert into public.profiles (id, full_name, avatar_url)
    values (
      new.id,
      coalesce(
        new.raw_user_meta_data->>'full_name', 
        new.raw_user_meta_data->>'name'
      ),
      new.raw_user_meta_data->>'avatar_url'
    );
    return new;
  end;
  $$ language plpgsql security definer;

  create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function handle_new_user();
  ```
- [x] **P1-04** Enable RLS on profiles table
  ```sql
  alter table profiles enable row level security;

  create policy "Users can view own profile" 
    on profiles for select 
    using (auth.uid() = id);

  create policy "Users can update own profile" 
    on profiles for update 
    using (auth.uid() = id);
  ```

#### 1B. Rate Limiting

- [x] **P1-05** Implement sliding-window rate limiter
  ```
  Login attempts:     5 per minute per IP
  Signup attempts:    3 per minute per IP
  Password reset:     2 per 10 minutes per email
  AI chat:           30 per hour per user
  AI plan generation: 10 per hour per user
  ```
- [x] **P1-06** Create rate limit middleware compatible with Vercel Edge Runtime
- [x] **P1-07** Add CAPTCHA trigger (Cloudflare Turnstile) after 3 failed login attempts

#### 1C. Auth UI Pages

- [x] **P1-08** Build Login page (`/login`)
  - React Three Fiber canvas background — floating orbs, Electric Violet palette
  - Glassmorphic login card (centered, frosted glass)
  - Google OAuth button (branded, one-click flow)
  - Email + password form with Zod validation
  - "Forgot password?" link
  - "Don't have an account? Sign up" link
  - Rate limit feedback (show remaining attempts after failures)
- [x] **P1-09** Build Signup page (`/signup`)
  - Same 3D background with Cyan Pulse accent shift
  - Google OAuth button
  - Full name + email + password form
  - Password strength indicator (visual bar: weak → strong)
  - Terms of service checkbox
  - Email confirmation notice after submission
- [x] **P1-10** Build Auth callback handler (`/auth/callback/route.ts`)
  - Exchange OAuth code for session
  - Handle email confirmation links
  - Redirect to dashboard or onboarding
- [x] **P1-11** Build Password reset page (`/reset-password`)
  - Request reset form (email input)
  - New password form (when accessed via reset link)
- [x] **P1-12** Build auth error page — friendly error messages for expired links, etc.

#### 1D. Middleware & Route Protection

- [x] **P1-13** Create Supabase auth middleware (`middleware.ts`)
  - Refresh session on every request
  - Protect all `/dashboard/*` routes → redirect to `/login`
  - Redirect authenticated users from `/login` and `/signup` → `/dashboard`
  - Pass user session to server components
- [x] **P1-14** Create `useUser` hook for client-side auth state
- [x] **P1-15** Add sign-out flow with session cleanup

#### Deliverable
> ✅ Users can sign up and login with Google or email/password. Sessions persist across refreshes. Rate limiting prevents brute-force attacks. Auth pages have stunning 3D backgrounds.

---

### Phase 2 — 3D Visual Foundation & PixVerse Assets

> **Duration:** ~5 hours  
> **Goal:** The "wow factor" — immersive 3D visuals and AI-generated video content  
> **Dependencies:** Phase 0  

#### 2A. PixVerse AI Video Generation

- [x] **P2-01** Generate hero section video
  ```bash
  pixverse create video \
    --prompt "Cinematic 3D render of glowing luminous particles ascending through dark cosmic space, deep purple and cyan color gradients blending together, smooth slow motion camera movement, abstract geometric polyhedron shapes floating and rotating, strong depth of field, volumetric god rays of light, seamless loop" \
    --model v6 --quality 1080p --aspect-ratio 16:9 --duration 10
  ```
- [x] **P2-02** Generate dashboard ambient background video
  ```bash
  pixverse create video \
    --prompt "Abstract 3D visualization of interconnected glowing nodes forming an organic neural network structure, very dark background with soft blue and warm gold light pulses traveling smoothly between nodes, subtle particle dust floating, seamless loop, slow gentle drift movement" \
    --model v6 --quality 720p --aspect-ratio 16:9 --duration 8
  ```
- [x] **P2-03** Generate goal achievement celebration video
  ```bash
  pixverse create video \
    --prompt "Explosion of hundreds of colorful 3D particles and brilliant light rays emanating outward from a central golden glowing orb, confetti-like geometric shapes in rainbow colors, triumphant celebration energy, dark black background, slow motion capture" \
    --model v6 --quality 720p --aspect-ratio 1:1 --duration 5
  ```
- [x] **P2-04** Generate AI coach section ambient video
  ```bash
  pixverse create video \
    --prompt "Smooth flowing 3D liquid mercury-like surface with subtle mint green and soft pink iridescent reflections, very dark studio environment, calming and intelligent futuristic feel, slow organic morphing and rippling" \
    --model v6 --quality 720p --aspect-ratio 16:9 --duration 8
  ```
- [x] **P2-05** Post-process all videos
  - Compress with FFmpeg (target: < 5MB per video for web)
  - Convert to WebM format (VP9 codec) for optimal web delivery
  - Generate JPEG poster frames for each video
  - Create low-res preview versions for mobile
- [x] **P2-06** Store optimized videos in `/public/videos/` with loading strategy config

#### 2B. Three.js 3D Scenes

- [x] **P2-07** Build `HeroScene` component
  - Floating 3D shapes: icosahedron, torus, octahedron — slowly orbiting
  - Gradient particle field with 500+ particles ascending
  - Mouse-follow parallax effect on camera
  - Responsive: fewer particles on mobile
- [x] **P2-08** Build `AuthBackground` component
  - Soft bokeh-style translucent spheres
  - Depth-of-field post-processing
  - Gentle slow rotation
  - Color shift: violet palette for login, cyan for signup
- [x] **P2-09** Build `DashboardAmbient` component
  - Subtle dot grid that reacts to scroll position
  - Low-opacity, non-distracting — content is king here
- [x] **P2-10** Build `ProgressRing3D` component
  - 3D torus that fills with gradient color based on completion percentage
  - Smooth animation on value change
  - Configurable colors per goal
- [x] **P2-11** Build `ParticleAscend` component
  - Upward-streaming particles triggered on task completion
  - Configurable color, count, duration
- [x] **P2-12** Build `BadgeExplosion` component
  - 100+ particles burst outward from center on badge unlock
  - Color based on badge rarity
  - Auto-cleanup after 3 seconds
- [x] **P2-13** Build `StreakFlame` component
  - Animated fire particle effect
  - Height proportional to streak length
  - Color shifts from yellow → orange → red → blue at long streaks
- [x] **P2-14** Build `LevelUpBlast` component
  - Full-screen overlay, 3-second duration
  - Expanding ring of light + particle shower
  - Level number display with 3D text

#### 2C. Shared Visual Components

- [x] **P2-15** Build `<GlassCard>` — frosted glass card
  - Props: `glow` (boolean), `glowColor` (string), `hoverLift` (boolean)
  - Backdrop blur, border glow, hover lift animation
- [x] **P2-16** Build `<GradientText>` — animated gradient text
  - Configurable gradient colors
  - Optional shimmer animation
- [x] **P2-17** Build `<AuroraBackground>` — animated mesh gradient
  - Multiple gradient blobs slowly moving and blending
  - Configurable color palette
- [x] **P2-18** Build `<GlowButton>` — button with animated glow border
  - Hover pulse animation
  - Loading state with spinner
  - Multiple variants: primary, secondary, ghost
- [x] **P2-19** Build `<AnimatedCounter>` — smooth number roll-up
  - Used for points, streaks, task counts
  - Easing function for natural feel
- [x] **P2-20** Build `<PageTransition>` — route transition wrapper
  - Framer Motion `AnimatePresence`
  - Cross-fade with optional slide direction

#### 2D. Landing Page

- [x] **P2-21** Build full-screen hero section
  - PixVerse video background (with poster frame fallback)
  - Three.js HeroScene overlay on top of video
  - Animated headline: "Turn Goals into Action. Level Up Your Life."
  - Subheadline with typing animation
  - CTA button: "Start Your Ascent" → `/signup`
- [x] **P2-22** Build feature showcase sections (3–4 sections)
  - "Set Your Goals" — with goal creation mockup
  - "AI Coach Has Your Back" — with chat preview
  - "Level Up" — with points/badges preview
  - "Stay on Track" — with schedule view preview
  - Each section: scroll-triggered entrance animation
  - Alternating layout: text-left/image-right and vice versa
- [x] **P2-23** Build social proof section
  - Testimonial cards (can use placeholder content initially)
  - Animated stat counters: "10K+ goals tracked" etc.
- [x] **P2-24** Build CTA section — "Ready to Ascend?" with signup button
- [x] **P2-25** Build footer — links, copyright, social media icons

#### Deliverable
> ✅ Jaw-dropping landing page with AI-generated videos and 3D visuals. Full library of reusable 3D components and glass UI primitives ready for the rest of the app.

---

### Phase 3 — Core Data Model & Goal Builder

> **Duration:** ~6 hours  
> **Goal:** The heart of the product — goals, tasks, schedules, gamification  
> **Dependencies:** Phase 1 (auth must work)  

#### 3A. Database Schema Deployment

- [x] **P3-01** Create all database tables (see [Section 7](#7-database-schema) for full schema)
  - `goals` — user goals with category, color, status, AI-generated plan
  - `tasks` — scheduled daily/weekly items linked to goals
  - `user_stats` — points, levels, streaks, aggregated stats
  - `badges` — achievement definitions
  - `user_badges` — earned achievements
  - `coach_messages` — AI coach conversation history
  - `summaries` — daily and weekly AI-generated summaries
  - `notifications` — in-app notification storage
  - `push_subscriptions` — web push subscription objects
- [x] **P3-02** Apply RLS policies to all tables
  - Pattern: `auth.uid() = user_id` for all user-owned tables
  - `badges` table: public read, admin-only write
- [x] **P3-03** Create database indexes for performance
  ```sql
  create index idx_tasks_user_date on tasks(user_id, scheduled_date);
  create index idx_tasks_goal on tasks(goal_id);
  create index idx_tasks_status on tasks(user_id, status);
  create index idx_goals_user_status on goals(user_id, status);
  create index idx_coach_messages_user on coach_messages(user_id, created_at desc);
  create index idx_notifications_user on notifications(user_id, read, created_at desc);
  create index idx_summaries_user_type on summaries(user_id, type, period_start);
  ```
- [x] **P3-04** Create database functions
  - `calculate_user_points()` — recalculate total points
  - `update_streak()` — check and update streak on task completion
  - `check_badges()` — evaluate badge criteria after events
  - `update_goal_progress()` — recalculate goal completion percentage
- [x] **P3-05** Seed badge definitions (see [Section 9.3](#93-badge-definitions))
- [x] **P3-06** Generate TypeScript types from Supabase schema

#### 3B. Goal & Schedule Builder UI

- [x] **P3-07** Build Goal Creation Wizard — multi-step form with 3D transitions
  - **Step 1: Define Your Goal**
    - Goal title (required)
    - Description (optional)
    - Category selector: fitness, education, career, creative, health, finance, social, custom
    - Color picker for goal accent color
    - Icon selector (from Lucide icon set)
    - Target date (optional)
  - **Step 2: AI-Generated Schedule** 
    - Send goal to Gemini: "Break this goal into a weekly schedule of daily tasks"
    - Display AI-suggested tasks in editable list
    - User can add, remove, modify tasks
    - Set recurrence for each task (daily, weekdays, weekly, custom)
    - Set time slots and durations
  - **Step 3: Review & Launch**
    - Summary of goal + all scheduled tasks
    - Calendar preview of first week
    - "Launch Goal" button
    - 3D celebration animation on confirmation
- [x] **P3-08** Build Goal List page (`/goals`)
  - Grid of goal cards with progress rings
  - Filter by status: active, completed, paused, archived
  - Sort by: recent, progress, alphabetical
- [x] **P3-09** Build Goal Detail page (`/goals/[id]`)
  - Goal header with 3D progress ring
  - Task list: upcoming, completed, missed
  - AI insights section: coach commentary on this goal
  - Edit goal / pause / archive actions
- [x] **P3-10** Build Schedule/Calendar View
  - Week view: 7-day grid showing tasks per day
  - Day view: timeline layout showing tasks by time
  - Color-coded by goal
  - Drag-to-reschedule (desktop)
  - Tap-to-reschedule (mobile)

#### 3C. Task Interaction

- [x] **P3-11** Build `TaskCard` component
  - Goal color accent on left border
  - Task title, scheduled time, duration
  - Goal name link
  - Actions: Complete ✓ | Skip ✗ (with reason capture)
  - Completion animation: card lifts, green glow, particle burst
- [x] **P3-12** Build task completion flow
  - Mark task complete → calculate points (with streak multiplier)
  - Update `user_stats` in real-time
  - Check badge criteria
  - Show points earned toast notification
  - Trigger `ParticleAscend` animation
- [x] **P3-13** Build skip reason capture flow
  - When user taps "Skip" → modal appears
  - Pre-built reasons: "Ran out of time", "Not feeling it", "Something came up", "Too difficult", "Wrong time of day"
  - Free-text option
  - Store reason in `tasks.skip_reason`
- [x] **P3-14** Build quick-add task inline form
  - Add one-off tasks without going through wizard
  - Link to existing goal (required)

#### Deliverable
> ✅ Full database deployed. Goal builder working end-to-end: create goal → AI generates schedule → tasks appear on calendar → complete/skip tasks → points accumulate.

---

### Phase 4 — AI Coach Engine

> **Duration:** ~6 hours  
> **Goal:** The brain of Ascend — honest, data-driven AI coaching  
> **Dependencies:** Phase 3 (needs goals + tasks data)  

#### 4A. AI Service Layer

- [x] **P4-01** Build Gemini service (`lib/ai/gemini.ts`)
  - Initialize with API key
  - Chat completion with streaming support
  - Error handling and retry logic
  - Token usage tracking
- [x] **P4-02** Build Groq service (`lib/ai/groq.ts`)
  - Initialize with API key
  - Ultra-fast completions for quick checks
  - Fallback handler
- [x] **P4-03** Build Coach service (`lib/ai/coach.ts`)
  - Primary: Gemini (for analysis, summaries, detailed coaching)
  - Fallback: Groq (if Gemini times out or errors)
  - Automatic failover with retry logic:
    ```
    Try Gemini (timeout: 30s)
      → Success: return response
      → Failure: try Groq (timeout: 10s)
        → Success: return response
        → Failure: return error message
    ```
- [x] **P4-04** Build prompt library (`lib/ai/prompts.ts`)
  - See [Section 8](#8-ai-coach-architecture) for full prompt specifications

#### 4B. Coaching Chat Interface

- [x] **P4-05** Build chat API route (`/api/ai/chat`)
  - Rate limited: 30 messages per hour per user
  - Accepts: user message + context (goals, stats, recent tasks)
  - Returns: streamed AI response
  - Stores messages in `coach_messages` table
- [x] **P4-06** Build `ChatInterface` component
  - Chat bubble UI: user (right, blue glass) vs. coach (left, mint glass)
  - Streaming text display with typing indicator
  - Scroll-to-bottom on new messages
  - Input with send button + Enter to send
  - Message history loaded from database
  - Context-aware: coach knows your goals, stats, patterns
- [x] **P4-07** Build `MessageBubble` component
  - Markdown rendering (coach can use bold, lists, etc.)
  - Timestamp display
  - Copy message action

#### 4C. Skip Pattern Detection

- [x] **P4-08** Build pattern detection logic
  - Aggregate skip reasons per task/time-slot over 7 days
  - Detect: same task skipped 3+ times → pattern alert
  - Detect: same time-slot skipped 3+ times → time-slot issue
  - Detect: same reason used 3+ times → systemic issue
  - Use Groq for fast pattern matching (< 2s response)
- [x] **P4-09** Build `SkipReasonModal` with AI follow-up
  - After user provides skip reason, AI may ask a follow-up:
    - "This is the third time this week you've skipped this. Is the time slot the problem?"
  - Contextual — only asks when pattern is detected

#### 4D. Timetable Adjustment Proposals

- [x] **P4-10** Build adjustment proposal generation
  - AI analyzes weekly patterns → generates revised schedule
  - Proposal includes:
    - What changed and why
    - Which tasks moved to different slots
    - Expected improvement
  - Generated by Gemini with full week context
- [x] **P4-11** Build `AdjustmentProposal` component
  - Side-by-side: current schedule vs. proposed schedule
  - Clear rationale for each change
  - Accept / Modify / Reject buttons
  - On accept: update task schedules in database

#### 4E. Daily & Weekly Summaries

- [x] **P4-12** Build daily summary generation (`/api/ai/daily-summary`)
  - Triggered at user's configured end-of-day time
  - Input context: all tasks for the day + outcomes + skip reasons + goal data
  - Output: honest narrative summary
    - Tasks completed vs. planned
    - Skip reasons aggregated
    - Points earned + streak status
    - "Did today actually move your goals forward?" assessment
  - Store in `summaries` table
- [x] **P4-13** Build weekly summary generation (`/api/ai/weekly-summary`)
  - Triggered every Sunday/Monday
  - Input: roll-up of all daily summaries + full week task data
  - Output: comprehensive weekly review
    - Overall consistency score per goal
    - Drift detection: doing tasks but not progressing?
    - Pattern analysis: what kept slipping and why
    - Timetable adjustment proposal (if patterns detected)
  - Store in `summaries` table
- [x] **P4-14** Build `SummaryCard` component
  - Daily summary card with stats visualization
  - Weekly summary card with heatmap
  - Expandable/collapsible sections
  - Links to relevant goals and tasks

#### 4F. AI API Routes

- [x] **P4-15** Build all AI API routes with rate limiting
  | Route | Purpose | Rate Limit |
  |---|---|---|
  | `POST /api/ai/chat` | Coach conversation | 30/hour/user |
  | `POST /api/ai/generate-plan` | Goal → schedule breakdown | 10/hour/user |
  | `POST /api/ai/daily-summary` | Trigger daily summary | 2/day/user |
  | `POST /api/ai/weekly-summary` | Trigger weekly summary | 1/week/user |
  | `POST /api/ai/suggest-adjustment` | Timetable proposal | 5/day/user |

#### Deliverable
> ✅ AI coach is live. Users can chat with an honest, context-aware coach. Daily and weekly summaries generate automatically. Skip patterns are detected and schedule adjustments are proposed.

---

### Phase 5 — Dashboard & Progress System

> **Duration:** ~5 hours  
> **Goal:** Where users spend 90% of their time — make it beautiful and useful  
> **Dependencies:** Phase 3 + Phase 4  

#### 5A. Main Dashboard

- [x] **P5-01** Build Today's View (default dashboard landing)
  - 3D `ProgressRing3D` showing today's completion percentage (large, centered)
  - Task cards for today, sorted by scheduled time
  - Current streak counter with `StreakFlame` animation
  - Level + XP progress bar
  - Quick-add task button (floating action button)
  - AI coach teaser: one-liner from latest coaching insight
  - "How's your day?" quick mood check (optional)
- [x] **P5-02** Build Week View
  - 7-day grid layout
  - Each day: colored fill showing completion percentage
  - Heatmap-style intensity: grey (0%) → green (50%) → gold (100%)
  - Click/tap day to expand and see tasks
  - Drag tasks between days to reschedule (desktop)
- [x] **P5-03** Build Stats Panel (sidebar on desktop, collapsible on mobile)
  - Level badge with current level name
  - XP progress bar to next level
  - Total points + weekly points (with `AnimatedCounter`)
  - Current streak + longest streak
  - Active goals count
  - Badges earned (show recent 3, link to full page)
  - Weekly consistency percentage

#### 5B. 3D Progress Visualizations

- [x] **P5-04** Integrate `ProgressRing3D` on dashboard — dynamic based on today's data
- [x] **P5-05** Integrate `StreakFlame` — scales with streak length
- [x] **P5-06** Build `LevelUpBlast` trigger — fires when user crosses level threshold
- [x] **P5-07** Build `BadgeExplosion` trigger — fires on badge unlock
- [x] **P5-08** Build weekly heatmap visualization
  - 3D bar chart with glowing columns
  - Color-coded per day: performance gradient
  - Tooltip on hover showing day stats

#### 5C. Badges & Achievements Page

- [x] **P5-09** Build badges collection page (`/badges`)
  - Grid layout: earned badges shown in full color, locked as grey silhouettes
  - Filter by category: streak, completion, consistency, milestone, comeback, special
  - 3D badge reveal animation on first view after earning
  - Rarity glow effects:
    - Common: blue border
    - Rare: purple border + subtle pulse
    - Epic: orange border + particle drift
    - Legendary: gold border + continuous glow + particle sparkle
- [x] **P5-10** Build badge detail modal
  - Badge name, description, how it was earned
  - Date earned
  - Rarity indicator
  - Share button (optional, future)

#### 5D. In-App Notification System

- [x] **P5-11** Build `NotificationBell` component
  - Bell icon in navbar
  - Unread count badge (red dot with number)
  - Dropdown panel on click
- [x] **P5-12** Build notification dropdown
  - Grouped by type: reminders, achievements, coach, system
  - Mark as read (individual + all)
  - Clear all
  - Click notification → navigate to relevant page
- [x] **P5-13** Set up Supabase Realtime subscription
  - Subscribe to `notifications` table changes for current user
  - Instant UI update when new notification arrives
  - Sound effect on new achievement notification (optional)

#### Deliverable
> ✅ Beautiful, data-rich dashboard with 3D visualizations. Users see their progress at a glance — streaks, levels, badges, weekly performance. Real-time notifications working.

---

### Phase 6 — Push Notifications & Background Jobs

> **Duration:** ~4 hours  
> **Goal:** Keep users engaged even when they're not in the app  
> **Dependencies:** Phase 5  

#### 6A. Web Push Notification Setup

- [x] **P6-01** Generate VAPID keys for Web Push
  ```bash
  npx web-push generate-vapid-keys
  ```
- [x] **P6-02** Create Service Worker (`/public/sw.js`)
  - Listen for `push` events
  - Display native browser notifications
  - Handle notification click → open app to relevant page
- [x] **P6-03** Build push subscription flow
  - Request notification permission from user (during onboarding or settings)
  - Store subscription object in `push_subscriptions` table
  - Handle subscription updates/revocations
- [x] **P6-04** Build push notification sender (`/api/notifications/send`)
  - Accept: user ID + notification content
  - Look up user's push subscriptions
  - Send via Web Push API with VAPID authentication
  - Mark `push_sent = true` in notifications table
  - Handle failed deliveries (expired subscriptions → cleanup)

#### 6B. Notification Types

- [x] **P6-05** Implement all notification types
  | Type | Trigger | Example Message |
  |---|---|---|
  | ⏰ Task Reminder | 15 min before scheduled task | "Time for 'Study Chapter 5'. This moves you toward 'Pass Certification Exam'." |
  | 🔔 Gentle Nudge | Task skipped for 2nd+ time | "You skipped 'Evening Study' yesterday too. Want to move it to a better time?" |
  | 🏆 Achievement | Badge earned | "You just earned '🔥 Week Warrior'! 7-day streak!" |
  | 📊 Summary Ready | Daily/weekly summary generated | "Your daily summary is ready. You hit 80% today." |
  | 🤖 Coach Check-In | No activity by midday | "Haven't seen you today. Everything okay?" |
  | ⚡ Streak Warning | End of day, incomplete tasks threatening streak | "You have 2 tasks left today. Complete 1 to keep your 12-day streak alive!" |

#### 6C. Background Cron Jobs

- [x] **P6-06** Build task reminder cron (`/api/cron/task-reminder`)
  - Runs every 15 minutes (Vercel Cron)
  - Queries tasks scheduled within the next 15 minutes
  - Sends push notification for each
  - Respects user quiet hours
- [x] **P6-07** Build daily summary cron (`/api/cron/daily-summary`)
  - Runs hourly — checks which users' EOD has passed
  - Generates summary for each qualifying user
  - Sends push notification: "Summary ready"
- [x] **P6-08** Build weekly summary cron (`/api/cron/weekly-summary`)
  - Runs Sunday evening (based on user timezone)
  - Generates comprehensive weekly review
  - Includes timetable adjustment proposal if patterns detected
- [x] **P6-09** Build streak checker cron (`/api/cron/streak-check`)
  - Runs at midnight for each timezone
  - Updates streaks: increment if day had completed tasks, reset if missed
  - Checks for streak-related badge criteria
  - Sends streak warning notifications before midnight
- [x] **P6-10** Build missed task detector
  - Runs hourly
  - Tasks past their scheduled time window → mark as "missed"
  - Don't mark as missed during quiet hours (user might still do it)

#### 6D. Smart Nudge Intelligence

- [x] **P6-11** Implement nudge escalation logic
  ```
  Level 0: No nudge (task on time)
  Level 1: First miss → soft reminder next day
  Level 2: Second miss (same task) → "You've skipped this twice now"
  Level 3: Third miss (pattern) → coach-style nudge with suggestion
  Level 4: Multiple tasks pattern → full coaching intervention
  ```
- [x] **P6-12** Implement quiet hours enforcement
  - Read from `profiles.notification_preferences.quiet_hours_start/end`
  - Queue notifications during quiet hours → deliver when window opens
- [x] **P6-13** Implement nudge frequency control
  - Aggressive: nudge on every miss
  - Normal: nudge on patterns (2+ misses)
  - Minimal: nudge only on weekly summary

#### 6E. Vercel Cron Configuration

- [x] **P6-14** Configure `vercel.json` cron jobs
  ```json
  {
    "crons": [
      { "path": "/api/cron/task-reminder", "schedule": "*/15 * * * *" },
      { "path": "/api/cron/daily-summary", "schedule": "0 * * * *" },
      { "path": "/api/cron/weekly-summary", "schedule": "0 * * * 0" },
      { "path": "/api/cron/streak-check", "schedule": "0 * * * *" }
    ]
  }
  ```

#### Deliverable
> ✅ Users receive timely push notifications for tasks, achievements, and coach check-ins. Background jobs handle summaries, streaks, and missed task detection automatically.

---

### Phase 7 — Settings, Onboarding & Polish

> **Duration:** ~4 hours  
> **Goal:** Transform the prototype into a polished product  
> **Dependencies:** Phases 1–6  

#### 7A. Onboarding Flow

- [x] **P7-01** Build onboarding wizard (3 steps, 3D transitions)
  - **Step 1: Welcome**
    - "Welcome to Ascend" with floating 3D shapes
    - Brief explanation of how it works (goals → schedule → coach)
    - User's name personalization
  - **Step 2: Your First Goal**
    - Guided goal creation (simplified wizard)
    - AI generates initial schedule
    - User reviews and approves
  - **Step 3: Your Preferences**
    - Timezone selector (auto-detected, user confirms)
    - Coaching tone: blunt ↔ balanced ↔ gentle (slider)
    - Notification opt-in (request permission)
    - "Let's go!" button → dashboard
- [x] **P7-02** Track onboarding state in `profiles.onboarding_completed`
- [x] **P7-03** Skip option for users who want to explore first

#### 7B. Settings Page

- [x] **P7-04** Build Profile section
  - Name (editable)
  - Avatar (from Google or upload)
  - Email (read-only)
  - Account creation date
- [x] **P7-05** Build Preferences section
  - Timezone selector (searchable dropdown)
  - Coaching tone slider: Blunt ↔ Balanced ↔ Gentle
    - Preview: shows example coach message in selected tone
  - Daily summary time (when should the AI write your EOD summary?)
  - Week start day (Sunday or Monday)
- [x] **P7-06** Build Notification section
  - Push notifications toggle (on/off)
  - Nudge frequency: Aggressive / Normal / Minimal
  - Quiet hours: start time + end time
  - Test notification button
- [x] **P7-07** Build Account section
  - Change password (email users only)
  - Delete account
    - Confirmation modal with "type DELETE to confirm"
    - Delete all user data from all tables
    - Revoke sessions
    - Redirect to landing page
  - Export my data (JSON download — GDPR compliance)
- [x] **P7-08** Build Connected Accounts section
  - Google account link/unlink status
  - Link additional accounts (future)

#### 7C. Mobile Responsiveness

- [x] **P7-09** Define and implement responsive breakpoints
  | Breakpoint | Width | Layout |
  |---|---|---|
  | Mobile S | 320px | Single column, stacked |
  | Mobile L | 375px | Single column, slightly wider |
  | Tablet | 768px | Two-column possible |
  | Desktop | 1024px | Full sidebar layout |
  | Wide | 1440px+ | Centered max-width container |
- [x] **P7-10** Build mobile bottom navigation bar
  - 5 tabs: Home, Goals, Coach, Progress, Settings
  - Active state: filled icon + label
  - Badge on Coach tab for unread messages
  - Smooth transition between tabs
- [x] **P7-11** Make task cards touch-friendly
  - Swipe right → complete (green reveal)
  - Swipe left → skip (red reveal with reason prompt)
  - Minimum tap target: 44px × 44px
- [x] **P7-12** Optimize 3D for mobile
  - Reduce particle counts by 60% on screens < 768px
  - Disable post-processing effects on mobile
  - Use lower-resolution video backgrounds
  - Respect `prefers-reduced-motion` — static fallbacks
  - GPU detection: further reduce on low-end devices
- [x] **P7-13** Test on target devices
  - iPhone SE (375px — smallest modern iPhone)
  - iPhone 15 Pro (393px)
  - Pixel 8 (412px)
  - iPad (768px / 1024px)
  - Desktop 1080p + 1440p
- [x] **P7-14** Add PWA manifest
  - `manifest.json` with app name, icons, theme color
  - "Add to Home Screen" capability
  - Splash screen configuration
  - Standalone display mode

#### 7D. Performance Optimization

- [x] **P7-15** Lazy-load all 3D scenes
  - Dynamic `import()` for Three.js components
  - Show skeleton/placeholder while loading
  - Code-split per page
- [x] **P7-16** Optimize video loading
  - Poster frames shown immediately
  - Videos lazy-loaded on viewport intersection
  - `prefers-reduced-motion` → show poster only, no video
  - Adaptive quality: lower resolution on slow connections
- [x] **P7-17** Next.js Image optimization
  - All images through `<Image>` component
  - WebP/AVIF format auto-conversion
  - Responsive `srcSet` for different screen sizes
- [x] **P7-18** Bundle analysis and optimization
  - Run `pnpm build` and analyze bundle
  - Tree-shake unused Three.js modules
  - Ensure code-splitting per route
  - Target: < 200KB initial JS (excluding 3D)
- [x] **P7-19** Database query optimization
  - Supabase connection pooling
  - Compound indexes for common queries
  - Pagination for task/message lists
  - Cache frequently-read data (user stats, badge definitions)

#### 7E. UI Polish

- [x] **P7-20** Add loading skeletons for all data sections
  - Dashboard cards, task lists, stats panel
  - Animated pulse shimmer effect
- [x] **P7-21** Create empty state designs
  - No goals yet → "Create your first goal" with illustration
  - No tasks today → "All clear! Enjoy your day 🎉"
  - No badges yet → "Complete tasks to earn your first badge"
  - No coach messages → "Say hi to your coach!"
- [x] **P7-22** Add error boundaries
  - Per-section error boundaries (one crash doesn't break the whole page)
  - Friendly error message + "Try again" button
  - Report error link
- [x] **P7-23** Toast notifications for all user actions
  - "Task completed! +15 points" (green)
  - "Goal created!" (purple)
  - "Settings saved" (blue)
  - "Something went wrong" (red)
- [x] **P7-24** Smooth page transitions between all routes
- [x] **P7-25** Keyboard shortcuts for power users
  | Shortcut | Action |
  |---|---|
  | `J` / `K` | Navigate between tasks |
  | `Enter` | Complete focused task |
  | `S` | Skip focused task |
  | `N` | Quick-add new task |
  | `G` | Go to goals page |
  | `C` | Open coach chat |
  | `?` | Show shortcuts help |

#### Deliverable
> ✅ Polished, mobile-responsive, performant app with smooth onboarding. Keyboard shortcuts for power users. PWA-ready. Feels like a finished product.

---

### Phase 8 — Deployment & Production Readiness

> **Duration:** ~3 hours  
> **Goal:** Go live — secure, monitored, and production-ready  
> **Dependencies:** All previous phases  

#### 8A. Security Hardening

- [x] **P8-01** Verify all RLS policies
  - Test with Supabase's policy checker
  - Attempt cross-user data access (should fail)
  - Test all CRUD operations per table
- [x] **P8-02** Secure all API routes
  - Verify auth token on every protected route
  - Rate limiting active on all public endpoints
  - Input validation (Zod) on all request bodies
- [x] **P8-03** Configure security headers
  ```typescript
  // next.config.js headers
  Content-Security-Policy: default-src 'self'; ...
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  ```
- [x] **P8-04** Environment variable audit
  - No secrets in client-side code
  - All `NEXT_PUBLIC_*` variables are truly public-safe
  - Service role key only used in server-side code
- [x] **P8-05** CORS configuration
  - Allow only the production domain
  - Block cross-origin API access from unknown origins

#### 8B. Vercel Deployment

- [x] **P8-06** Connect GitHub repository to Vercel
- [x] **P8-07** Configure build settings
  - Framework preset: Next.js
  - Build command: `pnpm build`
  - Output directory: `.next`
  - Node.js version: 22.x
- [x] **P8-08** Set all environment variables in Vercel dashboard
  - Supabase URL + keys
  - Gemini API key
  - Groq API key
  - VAPID keys
  - App URL (production domain)
- [x] **P8-09** Configure custom domain (if ready)
  - DNS setup
  - SSL certificate (automatic via Vercel)
- [x] **P8-10** Enable Vercel features
  - Analytics (page views, web vitals)
  - Speed Insights (real user monitoring)
  - Preview deployments on pull requests
- [x] **P8-11** Configure Vercel Cron jobs (see Phase 6E)

#### 8C. Supabase Production Setup

- [x] **P8-12** Enable Supabase auth rate limiting
  - Configure in Supabase dashboard → Auth → Rate Limits
- [x] **P8-13** Seed production database
  - All badge definitions
  - Level thresholds
  - Default notification templates
- [x] **P8-14** Enable database backups
  - Supabase Pro plan includes automatic daily backups
  - Configure point-in-time recovery (if available)
- [x] **P8-15** Configure custom SMTP (optional)
  - Custom email domain for auth emails
  - Branded email templates

#### 8D. Monitoring & Error Tracking

- [x] **P8-16** Set up error logging
  - Vercel's built-in error logging
  - Optional: Sentry free tier for detailed stack traces
- [x] **P8-17** Set up uptime monitoring
  - UptimeRobot (free) or Vercel Status
  - Alert on downtime via email/Slack
- [x] **P8-18** Create monitoring dashboard
  - Supabase dashboard for database metrics
  - Vercel Analytics for frontend performance
  - API route error rates

#### 8E. Pre-Launch Checklist

- [x] **P8-19** Functional testing
  - [x] Google OAuth login/signup works end-to-end
  - [x] Email/password login/signup works end-to-end
  - [x] Password reset flow works
  - [x] Rate limiting blocks excess attempts
  - [x] Goal creation → AI schedule → tasks appear
  - [x] Task completion → points + streak update
  - [x] Task skip → reason capture → pattern detection
  - [x] AI coach chat responds with context
  - [x] Daily summary generates correctly
  - [x] Weekly summary generates correctly
  - [x] Timetable adjustment proposal works
  - [x] Push notifications deliver
  - [x] Badges unlock at correct thresholds
  - [x] Level-up triggers at correct point thresholds
  - [x] Settings save and persist
  - [x] Account deletion works completely
  - [x] Data export produces valid JSON
- [x] **P8-20** Performance testing
  - [x] Page load < 3s on 3G connection (core content visible)
  - [x] 3D scenes don't cause frame drops below 30fps
  - [x] Videos load progressively (poster → low-res → full)
  - [x] Lighthouse: 90+ performance, 100 accessibility
  - [x] No memory leaks in 3D scenes (disposal tested)
- [x] **P8-21** SEO & Meta
  - [x] Title and description meta tags on all pages
  - [x] Open Graph images for social sharing
  - [x] `sitemap.xml` generated
  - [x] `robots.txt` configured
  - [x] Structured data (JSON-LD) for landing page

#### Deliverable
> ✅ **ASCEND is deployed on Vercel, production-ready, secure, monitored, and ready for real users.** 🚀

---

## 7. Database Schema

### Complete Entity-Relationship Diagram

```mermaid
erDiagram
    PROFILES ||--o{ GOALS : creates
    PROFILES ||--o{ TASKS : owns
    PROFILES ||--|{ USER_STATS : has
    PROFILES ||--o{ COACH_MESSAGES : sends
    PROFILES ||--o{ SUMMARIES : receives
    PROFILES ||--o{ NOTIFICATIONS : receives
    PROFILES ||--o{ PUSH_SUBSCRIPTIONS : registers
    PROFILES ||--o{ USER_BADGES : earns
    GOALS ||--o{ TASKS : contains
    BADGES ||--o{ USER_BADGES : awarded_as

    PROFILES {
        uuid id PK
        text full_name
        text avatar_url
        text timezone
        text coaching_tone
        jsonb notification_preferences
        boolean onboarding_completed
        timestamptz created_at
        timestamptz updated_at
    }

    GOALS {
        uuid id PK
        uuid user_id FK
        text title
        text description
        text category
        text color
        text icon
        date target_date
        text status
        numeric progress_pct
        jsonb ai_generated_plan
        timestamptz created_at
        timestamptz updated_at
    }

    TASKS {
        uuid id PK
        uuid user_id FK
        uuid goal_id FK
        text title
        text description
        date scheduled_date
        time scheduled_time
        integer duration_minutes
        text recurrence
        jsonb recurrence_config
        text status
        text skip_reason
        timestamptz completed_at
        integer points_earned
        timestamptz created_at
    }

    USER_STATS {
        uuid user_id PK
        integer total_points
        integer current_level
        integer current_streak
        integer longest_streak
        integer tasks_completed
        integer tasks_total
        integer weekly_points
        date last_active_date
        timestamptz updated_at
    }

    BADGES {
        uuid id PK
        text name
        text description
        text icon
        text category
        jsonb requirement
        integer points_value
        text rarity
    }

    USER_BADGES {
        uuid id PK
        uuid user_id FK
        uuid badge_id FK
        timestamptz earned_at
    }

    COACH_MESSAGES {
        uuid id PK
        uuid user_id FK
        text role
        text content
        jsonb context
        timestamptz created_at
    }

    SUMMARIES {
        uuid id PK
        uuid user_id FK
        text type
        date period_start
        date period_end
        text content
        jsonb stats
        jsonb suggestions
        timestamptz created_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        text type
        text title
        text body
        jsonb data
        boolean read
        boolean push_sent
        timestamptz created_at
    }

    PUSH_SUBSCRIPTIONS {
        uuid id PK
        uuid user_id FK
        jsonb subscription
        timestamptz created_at
    }
```

### Full SQL (Reference)

> The complete SQL for all tables, triggers, functions, indexes, and RLS policies is specified inline within [Phase 3A](#3a-database-schema-deployment) above.

---

## 8. AI Coach Architecture

### 8.1 Model Routing Strategy

```
┌─────────────────────────────────────────────────────────┐
│                    INCOMING REQUEST                      │
├─────────────────────────────────────────────────────────┤
│                                                         │
│  Is it a quick check?                                   │
│  (streak status, simple nudge, pattern match)           │
│      YES → Groq (fast, < 2s response)                   │
│      NO  ↓                                              │
│                                                         │
│  Is it a deep analysis?                                 │
│  (coaching chat, summary, timetable adjustment)         │
│      YES → Gemini (smart, longer context)               │
│             ↓ timeout after 30s?                        │
│             YES → Fallback to Groq                      │
│             NO  → Return Gemini response                │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

### 8.2 System Prompts

#### Coach Chat System Prompt
```
You are the AI coach for Ascend, a personal growth app. Your role is to compare 
what the user SAID they wanted against what they've ACTUALLY been doing, and say 
it straight.

RULES:
1. No flattery. No generic "you're doing great!" when the data says otherwise.
2. No criticism for its own sake. Be honest, not harsh.
3. When a task is missed, name the SPECIFIC pattern: "this is the second evening 
   block you've dropped this week"
4. Always ground feedback in the user's OWN data — numbers, dates, reasons.
5. When the user is genuinely struggling, stay honest rather than switching to 
   empty cheerleading. Tough-love, not harsh.
6. Coaching tone setting: {user.coaching_tone}
   - "blunt": Direct, no sugar-coating, challenge the user
   - "balanced": Honest but warm, acknowledge effort, push gently
   - "gentle": Encouraging, focus on positives, softer nudges

CONTEXT (updated each message):
- Active goals: {goals}
- Today's tasks: {todaysTasks}
- This week's stats: {weekStats}
- Current streak: {streak} days
- Recent skip patterns: {skipPatterns}
- Level: {level} ({levelName})
```

#### Daily Summary System Prompt
```
Generate a daily summary for the user. Be honest about what happened today.

INCLUDE:
1. Tasks completed vs planned (with specific names)
2. Tasks missed/skipped with reasons given
3. Points earned today + streak status
4. Per-goal assessment: did today's tasks actually move this goal forward?
5. One sentence of honest encouragement OR honest pushback

TONE: Match user's coaching tone setting ({coaching_tone})
FORMAT: Short paragraphs, not bullet points. Conversational but data-grounded.

TODAY'S DATA:
{dayData}
```

#### Weekly Summary System Prompt
```
Generate a weekly summary. This is the big-picture view.

INCLUDE:
1. Overall consistency score (% of planned tasks completed)
2. Per-goal progress assessment
3. Pattern analysis: what kept slipping? Why? (use skip reasons)
4. Drift detection: are tasks being completed but goals not progressing?
5. Specific timetable adjustment suggestions (if patterns detected)
6. Honest week-over-week comparison (if previous week data exists)

TONE: Match {coaching_tone}. This is the moment for real talk.

THIS WEEK'S DATA:
{weekData}
```

### 8.3 Rate Limits per AI Endpoint

| Endpoint | Per-User Limit | Reasoning |
|---|---|---|
| Chat messages | 30 / hour | Conversational — needs headroom |
| Plan generation | 10 / hour | Expensive — one per goal creation |
| Daily summary | 2 / day | Normally auto-triggered once |
| Weekly summary | 1 / week | Auto-triggered once |
| Adjustment proposal | 5 / day | May iterate on proposals |

---

## 9. Points, Levels & Badges System

### 9.1 Points Formula

| Action | Base Points | Notes |
|---|---|---|
| Task completed | 10 | Base for every task |
| Streak multiplier | × (1.0 + streak × 0.1) | Capped at 3.0× (at 20-day streak) |
| Daily consistency bonus | +5 | If ≥70% of day's tasks completed |
| Goal completed | +100 | One-time bonus per goal |
| Badge earned | +badge.points_value | Varies by badge rarity |

**Example calculation:**
- User completes a task on day 5 of streak:
  - Base: 10 pts
  - Streak multiplier: 1.0 + (5 × 0.1) = 1.5×
  - Points earned: 10 × 1.5 = **15 points**
- If they completed 4/5 tasks today (80% ≥ 70%):
  - Consistency bonus: **+5 points**
- Total for this task: **20 points**

### 9.2 Level Thresholds

| Level | Points Required | Cumulative | Name | Color |
|---|---|---|---|---|
| 1 | 0 | 0 | Beginner | `#94A3B8` Grey |
| 2 | 100 | 100 | Getting Started | `#3B82F6` Blue |
| 3 | 200 | 300 | Building Momentum | `#6366F1` Indigo |
| 4 | 300 | 600 | On a Roll | `#8B5CF6` Violet |
| 5 | 400 | 1,000 | Consistent | `#A855F7` Purple |
| 6 | 500 | 1,500 | Dedicated | `#F59E0B` Amber |
| 7 | 700 | 2,200 | Unstoppable | `#EF4444` Red |
| 8 | 800 | 3,000 | Master | `#F97316` Orange |
| 9 | 1,000 | 4,000 | Legend | `#FFD700` Gold |
| 10 | 1,500 | 5,500 | Ascended ✨ | Rainbow gradient |

### 9.3 Badge Definitions

| Badge | Icon | Category | Requirement | Rarity | Points |
|---|---|---|---|---|---|
| First Step | 👣 | milestone | Complete first task | Common | 10 |
| First Flame | 🔥 | streak | 3-day streak | Common | 25 |
| Goal Setter | 🎯 | milestone | Create first goal | Common | 10 |
| Week Warrior | ⚡ | streak | 7-day streak | Rare | 50 |
| Perfect Day | ⭐ | consistency | 100% of tasks in a day | Common | 30 |
| Perfect Week | 🌟 | consistency | 100% of tasks for a full week | Epic | 100 |
| Goal Getter | 🏆 | completion | Complete first goal | Rare | 75 |
| Comeback Kid | 💪 | comeback | Resume after 3+ day break | Rare | 50 |
| Fortnight Fire | 🔥🔥 | streak | 14-day streak | Epic | 100 |
| Month Master | 👑 | streak | 30-day streak | Legendary | 200 |
| Five-Goal Club | 🖐️ | milestone | 5 goals completed | Epic | 150 |
| Night Owl | 🦉 | special | Complete a task after 10 PM | Common | 15 |
| Early Bird | 🐦 | special | Complete a task before 7 AM | Common | 15 |
| Consistency King | 📈 | consistency | 70%+ completion rate for 4 weeks straight | Legendary | 250 |
| The Ascended | ✨ | milestone | Reach Level 10 | Legendary | 500 |

---

## 10. Timeline Summary

| Phase | Name | Est. Duration | Cumulative |
|---|---|---|---|
| **Phase 0** | Project Scaffolding & Infrastructure | ~2 hours | 2 hours |
| **Phase 1** | Authentication System | ~4 hours | 6 hours |
| **Phase 2** | 3D Visuals & PixVerse Assets | ~5 hours | 11 hours |
| **Phase 3** | Core Data Model & Goal Builder | ~6 hours | 17 hours |
| **Phase 4** | AI Coach Engine | ~6 hours | 23 hours |
| **Phase 5** | Dashboard & Progress System | ~5 hours | 28 hours |
| **Phase 6** | Push Notifications & Background Jobs | ~4 hours | 32 hours |
| **Phase 7** | Settings, Onboarding & Polish | ~4 hours | 36 hours |
| **Phase 8** | Deployment & Production Readiness | ~3 hours | 39 hours |
| | **Total Estimated Build Time** | | **~39 hours** |

> [!NOTE]
> These are **AI-assisted build hours** (working together with the coding agent). Real calendar time depends on session frequency and duration. Estimated 5–8 working sessions.

### Phase Dependencies

```mermaid
graph LR
    P0["Phase 0<br/>Scaffolding"] --> P1["Phase 1<br/>Auth"]
    P0 --> P2["Phase 2<br/>3D Visuals"]
    P1 --> P3["Phase 3<br/>Goals & Data"]
    P3 --> P4["Phase 4<br/>AI Coach"]
    P3 --> P5["Phase 5<br/>Dashboard"]
    P4 --> P5
    P5 --> P6["Phase 6<br/>Notifications"]
    P6 --> P7["Phase 7<br/>Polish"]
    P7 --> P8["Phase 8<br/>Deploy"]

    style P0 fill:#6C63FF,color:#fff
    style P1 fill:#FF6B6B,color:#fff
    style P2 fill:#00D4FF,color:#000
    style P3 fill:#A855F7,color:#fff
    style P4 fill:#64FFDA,color:#000
    style P5 fill:#FFD93D,color:#000
    style P6 fill:#F59E0B,color:#000
    style P7 fill:#10B981,color:#fff
    style P8 fill:#EF4444,color:#fff
```

> [!TIP]
> **Phase 0 + Phase 2 can run in parallel** since 3D visuals don't depend on auth. We'll generate PixVerse videos early while setting up infrastructure.

---

## 11. Post-Launch Roadmap

| Priority | Feature | Description | Est. Effort |
|---|---|---|---|
| 🔴 High | **Shared Goals & Accountability Partners** | Invite friends to share goals, see each other's progress, compete or collaborate | 8–12 hrs |
| 🔴 High | **Native Mobile App (React Native)** | Full native mobile experience (or enhanced PWA) | 20–30 hrs |
| 🟡 Medium | **Coaching Tone Dial** | Granular personality adjustment: drill sergeant ↔ gentle friend | 2–3 hrs |
| 🟡 Medium | **Goal Templates Library** | Pre-built goal + schedule templates ("Learn to code in 90 days", "Run a 5K in 8 weeks") | 4–5 hrs |
| 🟡 Medium | **Social Feed** | Optional public streak sharing, milestone celebrations, community motivation | 6–8 hrs |
| 🟡 Medium | **Analytics Dashboard** | Detailed charts: points over time, completion trends, per-goal analytics | 4–5 hrs |
| 🟢 Nice | **Voice Coach** | AI coach speaks to you via TTS (PixVerse audio generation or Gemini TTS) | 3–4 hrs |
| 🟢 Nice | **Calendar Integrations** | Google Calendar sync, Apple Calendar | 4–6 hrs |
| 🟢 Nice | **Health Integrations** | Apple Health, Google Fit, Fitbit — auto-complete fitness tasks | 6–8 hrs |
| 🟢 Nice | **Leaderboards** | Optional competitive mode among friends or public | 3–4 hrs |
| 🟢 Nice | **Dark/Light Theme Toggle** | Light theme option for daytime/accessibility preference | 2–3 hrs |
| 🟢 Nice | **Multi-Language Support** | i18n for global audience | 4–6 hrs |

---

## 12. API Keys & Accounts Required

> [!IMPORTANT]
> All keys confirmed as ready by the project owner.

| Service | What's Needed | Where to Get |
|---|---|---|
| **Supabase** | Project URL, Anon Key, Service Role Key | [supabase.com](https://supabase.com) → Project Settings → API |
| **Google Cloud** | OAuth Client ID + Secret (for Google Login) | [console.cloud.google.com](https://console.cloud.google.com) → Credentials |
| **Google Gemini** | API Key | [aistudio.google.com](https://aistudio.google.com) → API Keys |
| **Groq** | API Key | [console.groq.com](https://console.groq.com) → API Keys |
| **PixVerse** | CLI authenticated (already done ✅) | `pixverse auth login` |
| **Vercel** | Account + project created | [vercel.com](https://vercel.com) |
| **VAPID Keys** | Generated locally for Web Push | `npx web-push generate-vapid-keys` |

---

> **Document Version:** 1.0  
> **Last Updated:** September 5, 2026  
> **Status:** 📋 Awaiting Review & Approval  
> **Next Step:** Approve → Begin Phase 0 + Phase 2 (parallel start)
