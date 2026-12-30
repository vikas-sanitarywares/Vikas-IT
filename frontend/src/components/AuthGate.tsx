// Decides what to show before the app: first-time setup, sign-in, or the app itself.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { api, SIGNED_OUT_EVENT, type BranchPlace, type Me } from "@/lib/api";
import { done } from "@/lib/notify";
import { useMovementStore } from "@/lib/movement";
import { BAD_BRANCH_EVENT, useBranchStore } from "@/lib/branch";
import { Button } from "./ui/button";
import { Callout, ErrorState, Field, Input, Loading } from "./ui/primitives";

interface AuthValue {
  me: Me;
  isAdmin: boolean;
  /** View-only login: products and stock, nothing else. */
  isViewer: boolean;
  /** Accounts: only the GST comparison. */
  isAccounts: boolean;
  /** The branch every screen shows and records. Staff: their own, always.
   *  Admin: the one picked in the sidebar, or "" for all branches (view only). */
  branch: string;
  branches: string[];
  /** The same branches with their place and type, for lists grouped by place. */
  branchPlaces: (BranchPlace & { name: string })[];
  /** Admin only: work in another branch ("" = all branches). */
  switchBranch: (b: string) => void;
  signOut: () => Promise<void>;
}

// The branch the pending scan lists in this tab were made in.
const DRAFT_BRANCH = "stock-register-draft-branch";
const AuthContext = React.createContext<AuthValue | null>(null);

/** The signed-in user. Only used inside the app, where someone is always signed in. */
export function useAuth() {
  const v = React.useContext(AuthContext);
  if (!v) throw new Error("useAuth outside AuthGate");
  return v;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["auth"], queryFn: api.authStatus, staleTime: Infinity, retry: 1 });
  const [ended, setEnded] = React.useState(false);
  const chosen = useBranchStore((s) => s.branch);
  const setChosen = useBranchStore((s) => s.setBranch);
  const branches = status.data?.branches ?? [];
  const user = status.data?.user;
  const branch = !user ? "" : user.role !== "admin" && (user.role === "staff" || user.branch) ? user.branch
    : branches.find((b) => b.toLowerCase() === chosen.toLowerCase()) ?? "";

  // Scan lists belong to one branch. If the branch changes (an admin switches,
  // or a different person signs in at this desk), lists from the old branch go.
  React.useEffect(() => {
    if (!user) return;
    const prev = sessionStorage.getItem(DRAFT_BRANCH);
    if (prev !== null && prev !== branch) useMovementStore.getState().clearAll();
    sessionStorage.setItem(DRAFT_BRANCH, branch);
  }, [user, branch]);

  // The server no longer knows the chosen branch: go back to all branches.
  React.useEffect(() => {
    const onBad = () => { setChosen(""); qc.resetQueries({ predicate: (q) => q.queryKey[0] !== "auth" }); };
    window.addEventListener(BAD_BRANCH_EVENT, onBad);
    return () => window.removeEventListener(BAD_BRANCH_EVENT, onBad);
  }, [qc, setChosen]);

  // Any request that finds the session gone sends everyone back to sign-in.
  // Scanned-but-unconfirmed lists are kept, so nothing typed is lost.
  React.useEffect(() => {
    const onSignedOut = () => {
      if (qc.getQueryData<{ user: Me | null }>(["auth"])?.user) setEnded(true);
      qc.setQueryData(["auth"], (old: object | undefined) => (old ? { ...old, user: null } : old));
    };
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [qc]);

  const signedIn = async () => {
    setEnded(false);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
    await qc.invalidateQueries({ queryKey: ["auth"] });
  };

  const value = React.useMemo<AuthValue | null>(() => {
    const me = status.data?.user;
    if (!me) return null;
    return {
      me,
      isAdmin: me.role === "admin",
      isViewer: me.role === "viewer",
      isAccounts: me.role === "accounts",
      branch,
      branches,
      branchPlaces: branches.map((name) => ({ name, ...(status.data?.branch_details?.[name] ?? { place: "", kind: "" as const }) })),
      switchBranch: (b: string) => {
        if (me.role === "staff" || me.role === "accounts" || (me.role === "viewer" && me.branch)) return;
        setChosen(b);
        // Every number on screen belongs to a branch: load them all again.
        qc.resetQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
      },
      signOut: async () => {
        try { await api.logout(); } catch { /* the session may already be gone */ }
        useMovementStore.getState().clearAll();
        // Drop everything the previous user loaded, but keep the sign-in status query
        // itself (the screen is subscribed to it) and mark it signed out.
        qc.setQueryData(["auth"], (old: object | undefined) => (old ? { ...old, user: null } : old));
        qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
        done("Signed out");
      },
    };
  }, [status.data, qc, branch, branches, setChosen]);

  if (status.isPending) return <Loading className="h-screen" />;
  if (status.isError)
    return (
      <Screen>
        <ErrorState error={status.error} onRetry={() => status.refetch()} />
      </Screen>
    );
  const s = status.data;
  if (s.setup_needed) return <SetupScreen shop={s.shop} needsCode={!!s.setup_code_required} onDone={signedIn} />;
  if (!value) return <LoginScreen shop={s.shop} place={s.place} ended={ended} idleHours={s.idle_hours} onDone={signedIn} />;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4">
      <div className="w-full max-w-[380px]">{children}</div>
    </div>
  );
}

function Brand({ shop, sub }: { shop: string; sub: string }) {
  return (
    <div className="mb-6 flex flex-col items-center gap-3 text-center">
      <div className="grid size-11 place-items-center rounded-lg bg-slate-900 text-[14px] font-bold text-white">VS</div>
      <div>
        <h1 className="text-[18px] font-semibold">{shop}</h1>
        <p className="text-[13px] text-slate-500">{sub}</p>
      </div>
    </div>
  );
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? "text" : "password"} className="h-10 pr-10" />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded text-slate-500 hover:bg-slate-100"
        aria-label={show ? "Hide password" : "Show password"}
        tabIndex={-1}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

function LoginScreen({ shop, place, ended, idleHours, onDone }: { shop: string; place: string; ended: boolean; idleHours: number; onDone: () => void }) {
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await api.login(username.trim(), password);
      done("Signed in", `Welcome, ${user.name || user.username}`);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Brand shop={shop} sub={`Stock register · ${place}`} />
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold"><LockKeyhole className="size-4 text-slate-500" />Sign in</h2>
        {ended && (
          <Callout tone="warn">
            Your session ended (signed out, or no activity for {idleHours} hours). Sign in again. Anything you had scanned is still waiting.
          </Callout>
        )}
        <Field label="Username">
          <Input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" className="h-10" required />
        </Field>
        <Field label="Password">
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
        {error && <Callout tone="error">{error}</Callout>}
        <Button type="submit" size="lg" disabled={busy || !username.trim() || !password}>{busy ? "Signing in…" : "Sign in"}</Button>
        <p className="text-center text-[12px] text-slate-500">Forgot your password? Ask an admin to reset it.</p>
      </form>
    </Screen>
  );
}

function SetupScreen({ shop, needsCode, onDone }: { shop: string; needsCode: boolean; onDone: () => void }) {
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [username, setUsername] = React.useState("admin");
  const [password, setPassword] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const mismatch = again !== "" && again !== password;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError("The two passwords don't match");
    setBusy(true);
    setError("");
    try {
      const { user } = await api.setup({ username: username.trim(), name: name.trim(), password, setup_code: needsCode ? code.trim() : undefined });
      done("Admin account created", `Welcome, ${user.name || user.username}`);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Brand shop={shop} sub="First-time setup" />
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold"><ShieldCheck className="size-4 text-slate-500" />Create the admin account</h2>
        <p className="-mt-2 text-[13px] text-slate-500">
          The admin can do everything, including adding staff accounts. Your stock data is not changed.
        </p>
        {needsCode && (
          <Field label="Setup code" hint="The SETUP_CODE set in Vercel for this website.">
            <PasswordInput value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" required />
          </Field>
        )}
        <Field label="Your name">
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus className="h-10" placeholder="e.g. Vikas" />
        </Field>
        <Field label="Username">
          <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" className="h-10" required />
        </Field>
        <Field label="Password" hint="At least 8 characters, and not an easy one like vikas123.">
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} />
        </Field>
        <Field label="Password again">
          <PasswordInput value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required />
        </Field>
        {mismatch && <p className="-mt-2 text-[12px] text-out">The two passwords don't match.</p>}
        {error && <Callout tone="error">{error}</Callout>}
        <Button type="submit" size="lg" disabled={busy || !username.trim() || password.length < 8 || password !== again || (needsCode && !code.trim())}>
          {busy ? "Creating…" : "Create admin and sign in"}
        </Button>
      </form>
    </Screen>
  );
}
