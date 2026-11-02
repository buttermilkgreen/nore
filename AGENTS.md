### Change Logging Rule
Whenever you finish implementing or modifying a feature:
- Create a markdown file inside `.changes/` named with a short slug of the task (e.g., `.changes/add-dark-mode-toggle.md`).
- Inside, write up to 3 bullet points, very briefly, concisely and broadly describing what was added, fixed, or modified in simple, plain-English terms suitable for non-technical users.
- Do not touch other files in `.changes/`.
- Do not include changes that fix build issues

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
