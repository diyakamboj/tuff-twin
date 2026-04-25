# Health Navigator — Frontend Breakdown

## Overview
This repository is the frontend for **Helix / Health Navigator**, a React-based digital twin healthcare research platform built with Loveable and TanStack tooling. It is a client-side application designed around a simulation dashboard, patient cohort browser, research chat interface, and memory/notes workspace.

The frontend is currently self-contained: it uses in-app mock data and simulated clinical trajectories rather than calling a real backend API. The architecture is centered on:
- **TanStack React Router** for routing
- **TanStack React Start** as the app foundation
- **React + TypeScript** for UI and business logic
- **Tailwind CSS v4** plus Radix UI-inspired primitives for styling

## Tech Stack
- `react` / `react-dom` v19
- `typescript`
- `vite` for build and dev server
- `@tanstack/react-router` for routing
- `@tanstack/react-start` and `@tanstack/router-plugin`
- `tailwindcss` and `@tailwindcss/vite`
- `@radix-ui/react-*` component primitives
- `recharts` for simulation charts
- `lucide-react` for icons
- `react-hook-form`, `zod` (not obviously used in the currently read files, but present as validation tooling)
- `@hookform/resolvers` for form validation integration
- `react-resizable-panels` for resizable layout
- `clsx` + `tailwind-merge` for class composition
- `sonner` for notifications
- `vaul` for secure storage / state? (present in dependencies)

## Root Files
- `package.json` — app metadata, dependencies, scripts
- `vite.config.ts` — Vite configuration
- `tsconfig.json` — TypeScript configuration
- `styles.css` — global Tailwind / theme CSS
- `router.tsx` — application router setup with TanStack Router
- `routeTree.gen.ts` — generated route tree from the file-based router routes
- `src/routes/__root.tsx` — root route, HTML shell, top-level app layout

## App Shell & Routing
### `src/routes/__root.tsx`
- Defines the root route with `createRootRoute`
- Configures `<HeadContent>` meta tags and links the compiled stylesheet
- Wraps children in `AppStoreProvider` and `AppShell`
- Includes a custom 404 page

### `src/router.tsx`
- Creates the TanStack router from `routeTree`
- Sets `defaultErrorComponent` for global error handling
- Enables scroll restoration

### `src/routeTree.gen.ts`
- Auto-generated file from TanStack Router
- Maps `/`, `/patients`, `/research`, `/memory` to route modules
- Should not be manually edited

### Routes
- `src/routes/index.tsx` — Dashboard
- `src/routes/patients.tsx` — Patient selector and cohort browser
- `src/routes/research.tsx` — Research chat interface
- `src/routes/memory.tsx` — Notebook/memory view

## State, Store, and Data
### `src/lib/store.tsx`
This file is the global state container for the app.
- Uses React context to expose app state
- Stores:
  - active `patient`
  - selected `stack` of interventions
  - `scenarios` / simulation runs
  - `findings` / notebook entries
  - `activeMetric`
  - `isRunning` status
- Provides methods:
  - `toggleStack(id)`
  - `runScenario(interventionIds, name?)`
  - `removeScenario(id)`
  - `generateSummary()`
  - `addFinding(...)`
  - `removeFinding(id)`
- Simulates async operations with `setTimeout` to mimic backend latency

### `src/lib/mockData.ts`
This contains all of the mock clinical data and simulation logic.
- `patients` — patient profiles with clinical priors
- `interventions` — intervention metadata, categories, and descriptions
- `simulate()` — single intervention simulation over 24 months
- `simulateCombo()` — stacked intervention simulation with diminishing returns
- `CURRENT_CLINICIAN` — logged-in clinician metadata for the user menu
- `EXTRA_LIBRARY` / research dataset — papers used by the research agent

### `src/lib/agent.ts`
This file contains the conversational assistant logic.
- Defines `ChatMsg` message shape
- Implements keyword parsing via `parseInterventions()`
- Builds assistant response data in `buildAssistantResponse()`
- Produces suggested interventions and `research` output
- Computes explanatory reasoning and evidence summary
- Includes helper `whyChanged()` to explain metric differences

### `src/lib/utils.ts`
- Exposes `cn(...)`, a helper combining `clsx` and `tailwind-merge`
- Used across components for conditional Tailwind class names

## Core Components
### `src/components/AppShell.tsx`
The primary layout component.
- Renders sidebar navigation and top header
- Includes mobile-friendly nav on small screens
- Shows active patient summary and navigation links
- Uses `useLocation()` to highlight active route
- Wraps page content in a responsive layout

### `src/components/AssistantBar.tsx`
A reusable input card for submitting prompts.
- Contains text input, submit button, and suggestion chips
- Emits selected prompts through `onSuggestion`
- Designed to live in the Dashboard chat panel

### `src/components/SimulationChart.tsx`
Chart UI powered by `recharts`.
- Accepts metric selection and multiple series
- Draws baseline, intervention, and optional comparison lines
- Uses a responsive container and tooltip formatting
- Includes a reference line for the selected month

### `src/components/MetricCard.tsx`
Metric selection and comparison cards.
- Shows baseline vs intervention value
- Displays percent delta with direction icon
- Supports active state styling for chosen metric

### `src/components/UserMenu.tsx`
Clinician profile dropdown.
- Renders current clinician metadata
- Uses custom dropdown primitives from `components/ui/dropdown-menu`
- Shows NPI, email, affiliation, specialties
- Includes a sign-out action placeholder

## UI & Design System
### `src/components/ui/`
This folder contains custom primitive components and wrappers.
It includes utilities for:
- accordion
- alert dialog
- buttons
- cards
- charts
- checkboxes
- dropdown menus
- forms
- popovers
- tables
- tabs
- toggles
- tooltips
- layout helpers

These are likely custom wrappers around Radix UI primitives and Tailwind styling.

### `src/styles.css`
- Application-wide CSS file
- Loaded in the root route via `links`
- Likely includes Tailwind directives and design tokens

## Feature Breakdown by Route
### Dashboard (`src/routes/index.tsx`)
This is the most complex screen and the “core product” of the UI.
- Chat-style interaction with a simulated digital twin
- `messages` state for user / assistant exchange
- `input` and `thinking` state for prompt flow
- `tab` state for toggling between simulation, research, memory
- Time-based playback controls with `requestAnimationFrame`
- Simulation series derived from:
  - baseline trajectory (`simulate`)
  - combo trajectory (`simulateCombo`)
  - optional scenario comparison data
- Metric selection using `METRICS` from store
- Auto-generated insights inserted into chat after multiple runs
- Uses `buildAssistantResponse()` for AI-like summaries
- Includes charting, metric cards, scenario controls, and evidence cards

### Patients (`src/routes/patients.tsx`)
- Lists all patient profiles from `mockData`
- Allows selecting a patient to load into the simulation
- Highlights active patient and shows vital stats + comorbidities
- Also includes an action to jump directly back to the dashboard

### Research (`src/routes/research.tsx`)
- Open-ended research chat UI
- Uses a small in-memory research library from `mockData`
- Implements a simple relevance ranking based on query keywords
- Displays matched papers with metadata, tags, and key findings
- Supports suggested prompts and manual question submission

### Memory (`src/routes/memory.tsx`)
- Notebook for findings, auto-extracted results, AI summaries, and manual notes
- Tabbed filtering: all / auto / summary / note
- Label filtering and entry deletion
- Manual note composer overlay
- `generateSummary()` creates a cross-experiment summary from scenarios

## Data Flow Summary
1. User picks a patient in `/patients`
2. Patient state is stored in `AppStoreProvider`
3. On `/`, the dashboard pulls `patient`, `stack`, `scenarios`, and `findings`
4. When the user runs a scenario, `runScenario()` simulates outcomes and stores a `Scenario`
5. The run also auto-creates a `Finding` entry in memory
6. `/research` uses a separate library lookup and does not depend on `scenarios`
7. `/memory` surfaces findings and allows manual notes or summary generation

## Backend Context for Integration
Currently, the frontend is designed as a standalone simulation/proof-of-concept. There are a few clear integration points for a backend:
- patient profiles and cohort data (`mockData.patients`)
- interventions metadata (`mockData.interventions`)
- scenario runs and saved `scenarios`
- findings / notebook entries in `findings`
- research library contents if connected to real evidence sources
- clinician profile (`CURRENT_CLINICIAN`)

A backend could replace the mock data layer by exposing APIs such as:
- `GET /api/patients`
- `POST /api/scenarios`
- `GET /api/scenarios?patientId=...`
- `GET /api/findings`
- `POST /api/findings`
- `POST /api/research/query`

The application uses local React state only, so backend integration would likely happen in `src/lib/store.tsx` and `src/lib/agent.ts`.

## Notes for Backend Team
- The current frontend does not appear to call any fetch/API functions directly.
- Most data is mocked and generated on the client.
- The core app state is centralized in `src/lib/store.tsx`.
- Chat responses are deterministic and built in `src/lib/agent.ts`.
- The route structure is file-based and generated by TanStack Router.
- Styling and component consistency are managed through `src/components/ui/*` and Tailwind.

## Recommended File Walkthrough
If you want to understand the code quickly, follow these files in order:
1. `src/routes/__root.tsx`
2. `src/router.tsx`
3. `src/lib/store.tsx`
4. `src/lib/mockData.ts`
5. `src/lib/agent.ts`
6. `src/components/AppShell.tsx`
7. `src/routes/index.tsx`
8. `src/routes/patients.tsx`
9. `src/routes/research.tsx`
10. `src/routes/memory.tsx`

---

This breakdown should help your backend team understand the structure, data model, and the main integration boundaries for the Loveable-built frontend.
