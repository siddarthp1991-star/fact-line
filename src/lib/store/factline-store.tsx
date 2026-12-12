"use client";

/**
 * Client-side state for the UI shell (build step 1: local state, no DB yet).
 * Review actions are persisted to localStorage as a convenience only; the
 * database replaces this in step 3.
 */
import * as React from "react";
import type { Domain, RunBundle, UpdateTaskStatus } from "@/lib/model/types";
import { SAMPLE_BUNDLE } from "@/data/sample-brightedge";
import {
  approveResolution,
  CURRENT_USER,
  proposeResolution,
  reopenIssue,
  setTaskStatus,
  type ResolutionInput,
} from "@/lib/review/review";

const STORAGE_KEY = "factline:review-state:v1";

export type DrawerTarget =
  | { kind: "claim"; domainId: string; id: string }
  | { kind: "source"; domainId: string; id: string }
  | { kind: "metric"; domainId: string; id: string };

interface State {
  /** One bundle per domain (latest run). Run history arrives with the database. */
  bundles: Record<string, RunBundle>;
  order: string[];
  drawer: DrawerTarget | null;
  /** True once saved state (if any) has been loaded from this browser */
  ready: boolean;
}

type Action =
  | { type: "hydrate"; bundles?: Record<string, RunBundle>; order?: string[] }
  | { type: "update"; domainId: string; fn: (b: RunBundle) => RunBundle }
  | { type: "addDomain"; bundle: RunBundle }
  | { type: "drawer"; target: DrawerTarget | null }
  | { type: "reset" };

function initialState(): State {
  return {
    bundles: { [SAMPLE_BUNDLE.domain.id]: SAMPLE_BUNDLE },
    order: [SAMPLE_BUNDLE.domain.id],
    drawer: null,
    ready: true,
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "hydrate":
      return {
        ...state,
        bundles: action.bundles ?? state.bundles,
        order: action.order ?? state.order,
        ready: true,
      };
    case "update": {
      const b = state.bundles[action.domainId];
      if (!b) return state;
      return { ...state, bundles: { ...state.bundles, [action.domainId]: action.fn(b) } };
    }
    case "addDomain":
      return {
        ...state,
        bundles: { ...state.bundles, [action.bundle.domain.id]: action.bundle },
        order: [...state.order, action.bundle.domain.id],
      };
    case "drawer":
      return { ...state, drawer: action.target };
    case "reset":
      return initialState();
  }
}

interface Store {
  state: State;
  domains: Domain[];
  bundle: (domainId: string) => RunBundle | undefined;
  propose: (domainId: string, issueId: string, input: ResolutionInput) => void;
  approve: (domainId: string, issueId: string) => void;
  reopen: (domainId: string, issueId: string) => void;
  setTask: (domainId: string, taskId: string, status: UpdateTaskStatus) => void;
  addDomain: (hostname: string, brandName: string) => string;
  openDrawer: (target: DrawerTarget) => void;
  closeDrawer: () => void;
  reset: () => void;
}

const Ctx = React.createContext<Store | null>(null);

export function FactlineProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, undefined, () => ({ ...initialState(), ready: false }));
  const hydrated = React.useRef(false);

  // Load saved review state after mount (server render always starts from the sample).
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Pick<State, "bundles" | "order">;
        if (saved?.bundles && Array.isArray(saved.order) && saved.order.every((id) => saved.bundles[id])) {
          dispatch({ type: "hydrate", bundles: saved.bundles, order: saved.order });
        }
      }
    } catch {
      // Storage unavailable or corrupt: keep the sample state.
    }
    dispatch({ type: "hydrate" });
    hydrated.current = true;
  }, []);

  React.useEffect(() => {
    if (!hydrated.current) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ bundles: state.bundles, order: state.order }));
    } catch {
      // Ignore quota / privacy-mode errors.
    }
  }, [state.bundles, state.order]);

  const store = React.useMemo<Store>(() => {
    const now = () => new Date().toISOString();
    const update = (domainId: string, fn: (b: RunBundle) => RunBundle) => dispatch({ type: "update", domainId, fn });
    return {
      state,
      domains: state.order.map((id) => state.bundles[id].domain),
      bundle: (domainId) => state.bundles[domainId],
      propose: (domainId, issueId, input) =>
        update(domainId, (b) => proposeResolution(b, issueId, input, CURRENT_USER, now())),
      approve: (domainId, issueId) => update(domainId, (b) => approveResolution(b, issueId, CURRENT_USER, now())),
      reopen: (domainId, issueId) => update(domainId, (b) => reopenIssue(b, issueId, CURRENT_USER, now())),
      setTask: (domainId, taskId, status) =>
        update(domainId, (b) => setTaskStatus(b, taskId, status, CURRENT_USER, now())),
      addDomain: (hostname, brandName) => {
        const bundle = failedRunBundle(hostname, brandName, now());
        dispatch({ type: "addDomain", bundle });
        return bundle.domain.id;
      },
      openDrawer: (target) => dispatch({ type: "drawer", target }),
      closeDrawer: () => dispatch({ type: "drawer", target: null }),
      reset: () => {
        try {
          window.localStorage.removeItem(STORAGE_KEY);
        } catch {}
        dispatch({ type: "reset" });
      },
    };
  }, [state]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useFactline(): Store {
  const s = React.useContext(Ctx);
  if (!s) throw new Error("useFactline must be used inside <FactlineProvider>");
  return s;
}

/**
 * The live crawler is not wired up in this build. Adding a domain records a
 * run that failed for that reason, so the failure state is visible and honest.
 */
function failedRunBundle(hostname: string, brandName: string, now: string): RunBundle {
  const id = crypto.randomUUID();
  const runId = crypto.randomUUID();
  return {
    domain: {
      id,
      hostname,
      brandName,
      relationship: "own",
      createdBy: CURRENT_USER,
      createdAt: now,
      latestRunId: runId,
    },
    run: {
      id: runId,
      domainId: id,
      status: "failed",
      dataMode: "live",
      startedAt: now,
      finishedAt: now,
      pageLimit: 50,
      pagesDiscovered: 0,
      pagesIncluded: 0,
      pagesSkipped: 0,
      pagesFailed: 0,
      pagesProcessed: 0,
      claimsExtracted: 0,
      claimsRejected: 0,
      error: "The live crawler is not connected in this build yet. No pages were requested.",
      createdBy: CURRENT_USER,
    },
    sources: [],
    claims: [],
    issues: [],
    facts: [],
    tasks: [],
    decisions: [],
  };
}
