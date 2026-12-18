# FWI Product Experience 01 — design system

Direction: a restrained operational workspace, white navigation and work surfaces, slate information hierarchy, blue actions. This replaces neither the application's contracts nor its route/data boundaries. The previous five-concept studio is preserved separately.

- Canvas `#f6f8fb`; surface white; primary ink `#1c2536`; secondary ink `#626d80`; primary action `#335ce9`; borders `#e3e7ef`; amber is reserved for synthetic/unresolved context.
- Typography: local Segoe UI/Arial, no external font request. Page headings 25px, section headings 16px, body 13–14px, compact table data 12px. No decorative headline or marketing hero.
- Navigation: fixed desktop workspace rail; primary working routes grouped by task. Reference/fixture routes remain disclosed separately. The command dialog searches existing destinations only; it never creates a request or changes data.
- At <=800px the rail becomes a keyboard-operable overlay with Escape, focus entry and wrapping among visible controls; command search retains its accessible name. At <=1100px operational two-column panels stack. Table content retains local overflow wrappers from existing components.
- Components: existing React Button is reused; original forms, auth/session controls, validations, tables, loading/empty/error states and read/write guards remain the functional components. CSS supplies a consistent visual layer across all routes.
- Icons: 15 local Lucide SVG assets, ISC notice retained. Icons are decorative when accompanied by names; no emoji navigation and no remote icon/font request.
- Source labels explicitly distinguish API-backed pages, read-only fixtures and temporary DemoStore. The application does not expose a fake global location/date filter: existing authenticated site/session controls and page-specific query filters retain ownership.
- Stable event identity, per-observation mass basis/unit/provenance, missing vs zero, UNKNOWN/no-replay and HELD indicators are unchanged. No aggregate mass, cost, nutrition, forecasting or effective correction rule is introduced.
