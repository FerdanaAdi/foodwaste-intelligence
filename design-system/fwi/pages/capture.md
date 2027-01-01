# Capture — candidate interaction delta
Inherit `../MASTER.md`; no new visual token override. Owner visual acceptance pending.
Sources: `../../../frontend/src/pages/BackendCapturePage.tsx` and existing product capture presentation.
Persist original event separately from observations; repeat measurement does not create another generation event. Preserve units/basis/provenance, null versus 0 and explicit timestamp offset. Inputs need visible labels and errors; stale context cannot reset a newer draft or target. Do not automatically retry POST UNKNOWN.
Representative acceptance: keyboard-complete synthetic event and repeat observation, inspect timestamp alignment and primary-action contrast at desktop/mobile, verify event identity and measurement history. Existing contrast/timestamp/W22 defects remain open; no repair or execution claimed here.
