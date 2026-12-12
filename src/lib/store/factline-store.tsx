"use client";

/**
 * Client state backed by the API. Review actions are applied optimistically
 * with the same pure functions the server uses, then replaced by the server's
 * result (or rolled back with an error toast).
 */
import * as React from "react";
import { toast } from "sonner";
import type { CrawlRun, Domain, RunBundle, UpdateTaskStatus } from "@/lib/model/types";
import type { Session } from "@/lib/auth/session";
import { approveResolution, proposeResolution, reopenIssue, setTaskStatus, type ResolutionInput } from "@/lib/review/review";

export interface DomainSummary {
  domain: Domain;
  runs: CrawlRun[]; // newest first
  openIssues: number;
  highIssues: number;
  claims: number;
}

export type DrawerTarget =
  | { kind: "claim"; domainId: string; id: string }
  | { kind: "source"; domainId: string; id: string }
  | { kind: "metric"; domainId: string; id: string };

interface State {
  me: Session | null;
  domains: DomainSummary[] | null; // null while loading
  domainsError: string | null;
  bundles: Record<string, RunBundle>; // by run id
  bundleErrors: Record<string, string>;
  selectedRun: Record<string, string>; // domain id -> run id
  drawer: DrawerTarget | null;
}

type Action =
  | { type: "me"; me: Session | null }
  | { type: "domains"; domains: DomainSummary[] | null; error?: string | null }
  | { type: "bundle"; bundle: RunBundle }
  | { type: "bundleError"; runId: string; error: string }
  | { type: "select"; domainId: string; runId: string }
  | { type: "drawer"; target: DrawerTarget | null };

function reducer(state: State, a: Action): State {
  switch (a.type) {
    case "me":
      return { ...state, me: a.me };
    case "domains":
      return { ...state, domains: a.domains, domainsError: a.error ?? null };
    case "bundle": {
      const { [a.bundle.run.id]: _drop, ...bundleErrors } = state.bundleErrors;
      return { ...state, bundles: { ...state.bundles, [a.bundle.run.id]: a.bundle }, bundleErrors };
    }
    case "bundleError":
      return { ...state, bundleErrors: { ...state.bundleErrors, [a.runId]: a.error } };
    case "select":
      return { ...state, selectedRun: { ...state.selectedRun, [a.domainId]: a.runId } };
    case "drawer":
      return { ...state, drawer: a.target };
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  if (res.status === 401) {
    // Full reload on purpose: drop all client state when the session has ended
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    throw new Error("Sign in required");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}

interface Store {
  state: State;
  domains: Domain[];
  summary: (domainId: string) => DomainSummary | undefined;
  /** Run currently shown for a domain (selected, else latest) */
  runIdFor: (domainId: string) => string | null;
  bundle: (domainId: string) => RunBundle | undefined;
  refreshDomains: () => Promise<void>;
  loadBundle: (runId: string) => Promise<RunBundle | null>;
  selectRun: (domainId: string, runId: string) => void;
  startCrawl: (hostname: string, brandName: string, seedUrls: string[]) => Promise<{ domainId: string; runId: string }>;
  propose: (domainId: string, issueId: string, input: ResolutionInput) => void;
  approve: (domainId: string, issueId: string) => void;
  reopen: (domainId: string, issueId: string) => void;
  setTask: (domainId: string, taskId: string, status: UpdateTaskStatus) => void;
  openDrawer: (target: DrawerTarget) => void;
  closeDrawer: () => void;
  logout: () => Promise<void>;
}

const Ctx = React.createContext<Store | null>(null);

export function FactlineProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, {
    me: null,
    domains: null,
    domainsError: null,
    bundles: {},
    bundleErrors: {},
    selectedRun: {},
    drawer: null,
  });
  const stateRef = React.useRef(state);
  React.useLayoutEffect(() => {
    stateRef.current = state;
  });

  const refreshDomains = React.useCallback(async () => {
    try {
      dispatch({ type: "domains", domains: await api<DomainSummary[]>("/api/domains") });
    } catch (e) {
      dispatch({ type: "domains", domains: stateRef.current.domains ?? [], error: (e as Error).message });
    }
  }, []);

  const loadBundle = React.useCallback(async (runId: string) => {
    try {
      const b = await api<RunBundle>(`/api/runs/${runId}`);
      dispatch({ type: "bundle", bundle: b });
      return b;
    } catch (e) {
      dispatch({ type: "bundleError", runId, error: (e as Error).message });
      return null;
    }
  }, []);

  React.useEffect(() => {
    api<Session>("/api/auth/me")
      .then((me) => dispatch({ type: "me", me }))
      .catch(() => {});
    refreshDomains();
  }, [refreshDomains]);

  const store = React.useMemo<Store>(() => {
    const summary = (domainId: string) => state.domains?.find((d) => d.domain.id === domainId);
    const runIdFor = (domainId: string) => state.selectedRun[domainId] ?? summary(domainId)?.domain.latestRunId ?? null;

    /** Optimistic review action: apply locally, send, then trust the server's bundle. */
    const review = (
      domainId: string,
      local: (b: RunBundle, actor: string, now: string) => RunBundle,
      payload: Record<string, unknown>,
    ) => {
      const runId = runIdFor(domainId);
      const before = runId ? stateRef.current.bundles[runId] : undefined;
      if (!runId || !before) return;
      const actor = stateRef.current.me?.email ?? "you";
      dispatch({ type: "bundle", bundle: local(before, actor, new Date().toISOString()) });
      api<RunBundle>(`/api/runs/${runId}/review`, { method: "POST", body: JSON.stringify(payload) })
        .then((b) => {
          dispatch({ type: "bundle", bundle: b });
          refreshDomains();
        })
        .catch((e: Error) => {
          dispatch({ type: "bundle", bundle: before });
          toast.error(e.message);
        });
    };

    return {
      state,
      domains: (state.domains ?? []).map((d) => d.domain),
      summary,
      runIdFor,
      bundle: (domainId) => {
        const id = runIdFor(domainId);
        return id ? state.bundles[id] : undefined;
      },
      refreshDomains,
      loadBundle,
      selectRun: (domainId, runId) => dispatch({ type: "select", domainId, runId }),
      startCrawl: async (hostname, brandName, seedUrls) => {
        const ids = await api<{ domainId: string; runId: string }>("/api/domains", {
          method: "POST",
          body: JSON.stringify({ hostname, brandName, seedUrls }),
        });
        await refreshDomains();
        dispatch({ type: "select", domainId: ids.domainId, runId: ids.runId });
        return ids;
      },
      propose: (domainId, issueId, input) =>
        review(domainId, (b, actor, now) => proposeResolution(b, issueId, input, actor, now), { action: "propose", issueId, input }),
      approve: (domainId, issueId) =>
        review(domainId, (b, actor, now) => approveResolution(b, issueId, actor, now), { action: "approve", issueId }),
      reopen: (domainId, issueId) =>
        review(domainId, (b, actor, now) => reopenIssue(b, issueId, actor, now), { action: "reopen", issueId }),
      setTask: (domainId, taskId, status) =>
        review(domainId, (b, actor, now) => setTaskStatus(b, taskId, status, actor, now), { action: "task", taskId, status }),
      openDrawer: (target) => dispatch({ type: "drawer", target }),
      closeDrawer: () => dispatch({ type: "drawer", target: null }),
      logout: async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/login");
      },
    };
  }, [state, refreshDomains, loadBundle]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useFactline(): Store {
  const s = React.useContext(Ctx);
  if (!s) throw new Error("useFactline must be used inside <FactlineProvider>");
  return s;
}

const TERMINAL = new Set(["complete", "failed"]);

/**
 * Drives a running crawl: calls the step endpoint until the run finishes,
 * reloading the bundle after each step. Stops when the component unmounts;
 * the run resumes from the same point next time someone opens it.
 */
export function useCrawlPoller(domainId: string, runId: string | null, status: string | undefined) {
  const { loadBundle, refreshDomains } = useFactline();
  React.useEffect(() => {
    if (!runId || !status || TERMINAL.has(status)) return;
    let stopped = false;
    (async () => {
      while (!stopped) {
        try {
          const res = await fetch(`/api/runs/${runId}/step`, { method: "POST" });
          const body = (await res.json().catch(() => ({}))) as { status?: string; busy?: boolean; error?: string };
          if (stopped) return;
          const b = await loadBundle(runId);
          if (!b || TERMINAL.has(b.run.status)) {
            refreshDomains();
            return;
          }
          if (!res.ok) {
            toast.error(body.error ?? "Crawl step failed; retrying");
            await new Promise((r) => setTimeout(r, 5000));
          } else if (body.busy) {
            await new Promise((r) => setTimeout(r, 4000));
          }
        } catch {
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
    })();
    return () => {
      stopped = true;
    };
  }, [domainId, runId, status, loadBundle, refreshDomains]);
}
