### Change Logging Rule
Whenever you finish implementing or modifying a feature:
- Create a markdown file inside `.changes/` named with a short slug (e.g., `.changes/add-dark-mode-toggle.md`).
- Write 1 to 3 punchy, high-signal bullet points suitable for non-technical users.
- **Strict Brevity & Style**:
  - Maximum 1 sentence per bullet point (target 15–25 words).
  - Start directly with an active verb (*Added*, *Fixed*, *Updated*, *Moved*, *Removed*).
  - Focus strictly on the user-facing outcome—no implementation details, code names, or narrative backstory.
  - Group tightly coupled sub-tweaks into a single bullet rather than splitting them into separate sentences.
- Do not touch other files in `.changes/`.
- Do not include internal build/refactor fixes unless they impact end-user behavior.

### Release & Changelog Compilation Rule
When preparing a version release and updating `CHANGELOG.md`:
- **Synthesize & Condense**: Collate and condense points from `.changes/` into clean, distinct bullet points (1 sentence each, target 15–25 words).
- **Proportional Granularity**: Match the bullet count to the scale of the change. A minor tweak or single visual adjustment must collapse into exactly 1 high-level bullet describing the end outcome—never enumerate technical sub-aspects (e.g., insets, container heights, side pillars) as separate bullets.
- **Category Grouping**: Group feature points into logical thematic headings (e.g., `### Live Map & Dashboard`, `### Tides & Water Levels`, `### Vessel Photos`, `### Settings & Configuration`).
- **Dedicated Fixes Heading**: Always isolate bug fixes, styling corrections, or broken behaviors under their own dedicated `### Fixes` heading at the bottom of the release.
- **Strict Brevity & Style**:
  - Start directly with an active verb (*Added*, *Fixed*, *Updated*, *Streamlined*, *Removed*).
  - Focus strictly on high-signal user-facing outcomes—no narrative fluff or low-level implementation details.

### Frontend & UI Architecture Rule
When building, modifying, or extending user interface features:
- **Single Source of Truth**: All UI development must take place within `frontend/` (React 19 + TypeScript + Vite + Tailwind CSS). Do NOT modify the legacy fallback Jinja2 templates in `app/templates/` unless explicitly requested.
- **Component System (shadcn/ui)**: Build exclusively with **shadcn/ui** patterns and Radix UI primitives. Reuse and extend existing components in `frontend/src/components/ui/` (`Card`, `Button`, `Badge`, `Dialog`, `Table`, `Tabs`, `Switch`, `Slider`, `Popover`, etc.) rather than introducing foreign component libraries or custom raw HTML controls.
- **Theming & Color Tokens**: Always use semantic Tailwind color tokens (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `accent`, etc.) backed by CSS variables in `index.css`. Never hardcode static dark/light colors (e.g., `bg-zinc-950`, `text-black`, `#000`) so all screens render seamlessly in both Dark and Light mode.
- **Mobile Responsiveness**: Protect against horizontal scrolling by applying `min-w-0 max-w-full overflow-hidden` to cards, grid items, and tables.

### Architecture Documentation Rule
Whenever a new feature, backend service, data model, API endpoint, or major architectural component is introduced, modified, or removed:
- Review and update `ARCHITECTURE.md` to reflect the changes.
- Update relevant Mermaid diagrams (data flow, state machines, schemas) if components, flows, or tables were altered.
- Keep component lists (e.g., core subsystems, frontend component breakdown) aligned with the active codebase.
