import { WorkspaceShell } from './workspace/WorkspaceShell';
import { Toasts } from './components/Toasts';

/**
 * Phase 2A entry point.
 *
 * The application opens directly into the document-first workspace. The React
 * Flow node canvas that defined Phase 1 is deliberately absent from this tree
 * (PHASE_2A_PAGE_EDITOR_REDESIGN.md §3, §30.2).
 *
 * The Phase 1 engine is NOT gone — `src/engine/*` (resolver, formula sandbox,
 * graph ordering), `src/function-packs/*`, `src/export/*`, and the server proxy
 * are all retained and now serve documents, rules, live tokens, and AI actions.
 * See ARCHITECTURE_PHASE_2A.md.
 */
export default function App() {
  return (
    <>
      <WorkspaceShell />
      <Toasts />
    </>
  );
}
