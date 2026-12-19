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

## Owner-review revision: task-centered composition

- The start page is an operational summary composed from the existing authorized DQ endpoint, not an unrelated fixture or a hardcoded counter. Tasks identify the reason for attention and link to the same event. Events and observations are separate denominators.
- URL operation-date/stage context is carried only to views whose clients implement those filters. Site state remains in the authenticated boundary, not duplicated in UI state. Page-local search is labelled as such.
- Capture uses a three-step orientation, source-linked observation history and the original complete form. Evidence and review begin with a bounded selectable event list; technical ID workflows remain available under disclosure. Evidence title/source search and record inspectors reduce repetition.
- Production is task-tabbed (recipe, batch, lineage). Forms stay mounted so task switching retains drafts; no switch issues a POST. The lineage inspector displays only returned source/target relationships and offers local node selection. It does not pretend that every node is waste or that line width expresses mass.
- Session bar compacts site selection, logout and technical disclosure; mobile prioritizes these controls before work content. Every rendered image is inspected at full page as well as viewport width; local scroll and clipping are considered separately from page overflow.
- Professional source patterns applied: task follow-up (Winnow/Leanpath), operational monitoring and traceability (FoodDocs/Odoo), contextual resource search (Stripe). No proprietary assets, quantitative claims, branding or formulas copied.

## Final operational composition
- Task navigation uses native buttons and aria-pressed, rather than decorative numbered cards. One working task visible; mounted hidden panels preserve drafts.
- Confirmed source labels derive only from authorized matching records. Manual identifiers live under explicit disclosure; no fake catalogue or permission claim.
- Timestamp entry uses visible date/time/offset labels plus an accurately named advanced source field, without a default timezone.
- Existing blue/slate identity, local Lucide assets and responsive shell remain. Screenshots and before/after pairs establish the actual result, not a new design exploration.
