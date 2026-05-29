# SQLSend UI Refactor Plan

## Context

The UI was built feature-first and has accumulated significant duplication. Raw Tailwind class strings are repeated inline everywhere, there are no shared UI primitives, and the two largest route files (`jobs/new.tsx` and `jobs/$id_.edit.tsx`) are ~95% identical. The visual design is a default light-mode gray/blue palette with no design system.

This refactor addresses three areas: adopting shadcn/ui as a component foundation with a Linear-inspired dark theme, eliminating code duplication, and extracting reusable compositions from repeated patterns.

**What's not changing:** backend server functions, database schema, engine, routing structure, URL paths.

---

## 1. shadcn/ui + Dark Theme

### Setup

Initialize shadcn with the preset theme and base style:

```sh
pnpm dlx shadcn@latest init --preset b1VlIttI --base base
```

This brings in `tailwind-merge`, `clsx`, `class-variance-authority`, and Radix UI primitives as dependencies. After init, configure the shadcn path alias to use `#/components/ui` (matching the project's existing `#/*` → `./src/*` convention) and verify the `cn()` utility is generated at `src/lib/cn.ts` (or move it there if shadcn places it elsewhere).

### Color Tokens

Replace all hardcoded Tailwind colors with CSS custom properties in `src/styles.css` using shadcn's HSL convention. This is dark-only (not a light/dark toggle). Target palette:

- **Backgrounds**: near-black page (`~#0d0d0d`), slightly lighter surfaces/cards (`~#171717`), elevated surfaces (`~#212121`)
- **Text**: white/near-white primary, muted gray (`~#8c8c8c`) for secondary/labels
- **Borders**: subtle dark gray (`~#292929`)
- **Primary accent**: violet-blue (`~#5e6ad2`, Linear's signature hue)
- **Status colors**: muted/desaturated green (success), red (error), amber (warning), blue (info)

Start from shadcn's default dark theme values and shift the primary hue toward Linear's violet-blue. Tune visually once the login page is restyled.

### Components to Install

These map directly to patterns already in the codebase:

| shadcn component | Replaces |
|---|---|
| `Button` | 8+ repeated primary/secondary/danger button class strings |
| `Input` | 12+ repeated input class strings |
| `Select` | All `<select>` dropdowns (connection, provider, status filter) |
| `Textarea` | SQL editor, service account key, query preview inputs |
| `Badge` | `RunStatusBadge`, `RowStatusBadge`, enabled/paused pills, variable status pills |
| `Tabs` | Hand-rolled tab switchers in job detail and run results filter |
| `DropdownMenu` | Hand-rolled menu in job detail (gains keyboard nav + accessibility) |
| `Alert` | 8+ repeated error/warning/success banner patterns |
| `Table` | 6+ hand-crafted table patterns |
| `Dialog` | Delete confirmation (currently inline state toggle) |
| `Separator` | `<hr className="border-gray-200" />` dividers |

### Restyling Approach

Work route-by-route, replacing raw HTML elements with shadcn components. Each route file gets simpler — a `<Button>` replaces 1 line instead of a `<button className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">` blob.

---

## 2. Deduplication

### Pipeline Form (biggest win: ~400 lines)

`src/routes/jobs/new.tsx` (508 lines) and `src/routes/jobs/$id_.edit.tsx` (527 lines) are nearly identical. The following logic is duplicated verbatim:

- Connection dropdown + auto-select when only one exists
- SQL textarea + debounced auto-preview mutation
- Preview results display (loading → error → results table with metadata)
- Provider dropdown + auto-select when only one exists
- Template ID input + debounced template variable fetching
- Recipient column fetching when provider changes
- `requiredVariables` memo (deduped merge of recipient columns + template variables)
- `columnMapping` memo (auto-match required variables to query columns by name)
- Variable status pills with mapped/unmapped indicators
- Unmet variables warning message
- Pipeline name input
- Schedule picker
- Form validation (`isFormValid`)

**Plan:** Extract a `usePipelineForm` hook at `src/components/pipeline-form/use-pipeline-form.ts` that encapsulates all shared state, effects, and derived data. Build a single `PipelineForm` component at `src/components/pipeline-form/pipeline-form.tsx` that renders the shared JSX. The hook takes a `mode: 'create' | 'edit'` parameter and optional initial values. The form component takes an `onSubmit` callback and submit button label.

The two route files shrink to thin wrappers:
- `jobs/new.tsx`: loader + `PipelineForm` with `mode="create"` + `onSubmit` that calls `createJobFn`
- `jobs/$id_.edit.tsx`: loader + fetch existing job + `PipelineForm` with `mode="edit"` + initial values + `onSubmit` that calls `updateJobFn`

### Query Preview Display (3 occurrences)

The loading → error → inline error → results table + metadata pattern appears in:
- `jobs/new.tsx` (lines 261-304)
- `jobs/$id_.edit.tsx` (lines 277-320)
- `settings/connections/$id.tsx` (lines 214-242)

**Plan:** Extract a `QueryPreview` component at `src/components/query-preview.tsx`. Takes a preview mutation result and renders the appropriate state. Used by `PipelineForm` and the connection detail page.

### Delete Confirmation (2 occurrences)

The confirm state → danger zone → confirm/cancel buttons pattern appears in:
- `routes/jobs/$id.tsx` SettingsTab (lines 582-624)
- `routes/settings/providers/$id.tsx` (lines 228-255)

**Plan:** Extract a `DeleteConfirmation` component. Takes `onConfirm`, `isPending`, `title`, and `description` props. Can be implemented as a `Dialog` (shadcn) for a cleaner UX, or kept as an inline expandable section.

### Test Connection Result (3 occurrences)

The CheckCircle/XCircle success/error display after testing a connection:
- `src/components/connection-form.tsx` (lines 238-264)
- `src/components/provider-form.tsx` (lines 207-233)
- `routes/settings/providers/$id.tsx` (lines 198-224)

**Plan:** Extract a `TestResult` component. Takes `{ success: boolean; latencyMs?: number; error?: string } | null` and renders the appropriate icon + message.

---

## 3. Component Reuse & Composition

### Layout Patterns to Extract

These inline patterns are repeated across 4+ routes and should become shared components:

**`PageHeader`** — Title + optional actions + optional subtitle. Currently every route has its own `<h2 className="text-2xl font-bold">` + action buttons arrangement.
```
Props: title, subtitle?, children (action slot)
```

**`BackLink`** — `<ChevronLeft /> Back to X` link. Repeated in 4 routes with identical styling.
```
Props: to (route path), params?, label
```

**`EmptyState`** — "No X yet" centered message with optional CTA. Repeated for pipelines, connections, providers, and runs.
```
Props: title, description?, action? (link or button)
```

**`DetailGrid`** — The `<dl>` grid pattern for displaying key-value metadata. Repeated in run detail, connection detail, provider detail, and job config tab.
```
Props: items: Array<{ label: string, value: ReactNode }>
```

**`Sidebar`** — Extract from `__root.tsx` RootComponent into its own component at `src/components/layout/sidebar.tsx`. This makes the root layout cleaner and the sidebar independently maintainable.

### Where These Land

```
src/components/
  ui/                          ← shadcn primitives (Button, Input, etc.)
  layout/
    sidebar.tsx                ← extracted from __root.tsx
    page-header.tsx
    back-link.tsx
    empty-state.tsx
    detail-grid.tsx
  pipeline-form/
    use-pipeline-form.ts       ← shared hook
    pipeline-form.tsx           ← unified form component
  query-preview.tsx            ← extracted from 3 locations
  delete-confirmation.tsx      ← extracted from 2 locations
  test-result.tsx              ← extracted from 3 locations
  connection-form.tsx          ← existing, restyled with primitives
  provider-form.tsx            ← existing, restyled with primitives
  run-status-badge.tsx         ← existing, restyled as Badge variant
  schedule-picker.tsx          ← existing, restyled with primitives
  dry-run-banner.tsx           ← existing, restyled with Alert
  results-table.tsx            ← existing, restyled with Table
```

### Refactored Existing Components

Each existing component gets restyled to use UI primitives instead of inline classes:

- **`ConnectionForm`** / **`ProviderForm`**: Replace raw `<input>`, `<select>`, `<textarea>`, `<button>` with `Input`, `Select`, `Textarea`, `Button`. Extract test result display to `TestResult` component.
- **`RunStatusBadge`**: Becomes a thin wrapper around shadcn `Badge` with status-specific variants.
- **`SchedulePicker`**: Replace raw `<input>` with `Input`. Style the preview text with token colors.
- **`DryRunBanner`**: Replace hand-rolled colored divs with `Alert` variants (success, destructive, warning).
- **`ResultsTable`**: Replace hand-crafted `<table>` with shadcn `Table` components (`TableHeader`, `TableBody`, `TableRow`, `TableCell`).

---

## Implementation Order

1. **shadcn setup + login page** — Install shadcn, define dark tokens, create `cn()`, restyle `login.tsx`. Validates the theme works end-to-end.
2. **Sidebar + app shell** — Extract `Sidebar`, build `PageHeader`/`BackLink`, restyle `__root.tsx`. The app looks dark.
3. **Table/Badge + list pages** — Install Table/Badge components, build `EmptyState`, restyle `index.tsx` (pipelines list) and `settings/index.tsx`.
4. **Pipeline form unification** — Extract `usePipelineForm` hook and `PipelineForm` component. Replace `jobs/new.tsx` and `jobs/$id_.edit.tsx`. Extract `QueryPreview` and `VariablePills`.
5. **Remaining routes** — Restyle job detail (`$id.tsx`), run detail (`$id_.runs.$runId.tsx`), connection detail, provider detail. Extract `DeleteConfirmation`, `TestResult`, `DetailGrid` as encountered.
