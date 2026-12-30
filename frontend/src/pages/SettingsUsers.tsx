// Settings → My account (everyone) and Users (admin).
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, LogOut, Plus, Users as UsersIcon } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { useAuth } from "@/components/AuthGate";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, EmptyState, ErrorState, Field, Input, Loading } from "@/components/ui/primitives";
import { ConfirmDialog, Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, Select } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { api, type Role, type SessionRow, type UserRow } from "@/lib/api";
import { fmtDate, fmtTime } from "@/lib/utils";

const when = (ts?: string | null) => (ts ? `${fmtDate(ts)} ${fmtTime(ts)}` : "—");

/** "Chrome on Windows" from a browser's user-agent text. */
function device(ua: string) {
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

function errText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

function SessionsTable({ rows, showUser, onEnd }: { rows: SessionRow[]; showUser?: boolean; onEnd: (s: SessionRow) => void }) {
  return (
    <Table stack>
      <THead>
        <tr>
          {showUser && <TH>User</TH>}
          <TH>Device</TH>
          <TH className="w-32">Address</TH>
          <TH className="w-40">Signed in</TH>
          <TH className="w-40">Last active</TH>
          <TH className="w-28" />
        </tr>
      </THead>
      <TBody>
        {rows.map((s) => (
          <TR key={s.id}>
            {showUser && <TD cell="title" className="font-medium">{s.name || s.username}</TD>}
            <TD cell={showUser ? "plain" : "title"}>
              <span className="inline-flex items-center gap-2"><Laptop className="size-4 text-slate-400" />{device(s.user_agent)}</span>
              {s.current && <Badge tone="in" className="ml-2">This device</Badge>}
            </TD>
            <TD label="Address" className="font-mono text-[12px] text-slate-600">{s.ip || "—"}</TD>
            <TD label="Signed in" className="tabular text-slate-600">{when(s.created_at)}</TD>
            <TD label="Last active" className="tabular text-slate-600">{when(s.last_seen)}</TD>
            <TD align="right" cell="plain">
              {!s.current && <Button variant="ghost" size="sm" onClick={() => onEnd(s)}><LogOut />Sign out</Button>}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

// ------------------------------------------------------------ my account
export function MyAccount() {
  const { me } = useAuth();
  const sessions = useQuery({ queryKey: ["my-sessions"], queryFn: api.mySessions });
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [end, setEnd] = React.useState<SessionRow | null>(null);

  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) return setError("The two new passwords don't match");
    setBusy(true);
    setError("");
    try {
      await api.changePassword(current, next);
      done("Password changed", "Other devices were signed out");
      setCurrent(""); setNext(""); setAgain("");
      sessions.refetch();
    } catch (err) {
      setError(errText(err)); failed(errText(err));
    } finally {
      setBusy(false);
    }
  };
  const endOne = async () => {
    if (!end) return;
    try { await api.endSession(end.id); done("Device signed out"); } catch (e) { failed(errText(e)); }
    setEnd(null);
    sessions.refetch();
  };
  const endOthers = async () => {
    try { await api.endOtherSessions(); done("All other devices signed out"); } catch (e) { failed(errText(e)); }
    sessions.refetch();
  };
  const others = (sessions.data ?? []).filter((s) => !s.current).length;

  return (
    <>
      <Card>
        <CardHeader title="Change password" description={`Signed in as ${me.username} (${me.role}). Changing it signs out your other devices.`} />
        <form onSubmit={change} className="flex flex-wrap items-end gap-3 p-4">
          <Field label="Current password" className="w-[220px]">
            <Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
          </Field>
          <Field label="New password" className="w-[220px]">
            <Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
          </Field>
          <Field label="New password again" className="w-[220px]">
            <Input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required />
          </Field>
          <Button type="submit" disabled={busy || !current || next.length < 8 || next !== again}>Change password</Button>
          <p className="w-full text-[12px] text-slate-500">At least 8 characters, and not an easy one like vikas123.</p>
          {error && <Callout tone="error" className="w-full">{error}</Callout>}
        </form>
      </Card>
      <Card className="overflow-hidden">
        <CardHeader
          title="Where you're signed in"
          description="Each browser you sign in from has its own session. It ends after a period without use, or when you sign it out here."
          actions={others > 0 && <Button variant="outline" size="sm" onClick={endOthers}><LogOut />Sign out other devices</Button>}
        />
        {sessions.isPending ? <Loading /> : sessions.isError ? <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} /> : (
          <SessionsTable rows={sessions.data} onEnd={setEnd} />
        )}
      </Card>
      <ConfirmDialog open={!!end} onOpenChange={(v) => !v && setEnd(null)} title="Sign out this device?" confirmLabel="Sign out" onConfirm={endOne}>
        {end && <>{device(end.user_agent)} ({end.ip || "unknown address"}) will have to sign in again.</>}
      </ConfirmDialog>
    </>
  );
}

// ----------------------------------------------------------------- users
export function Users() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ["users"], queryFn: api.users });
  const sessions = useQuery({ queryKey: ["all-sessions"], queryFn: api.allSessions });
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [end, setEnd] = React.useState<SessionRow | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["users"] }); qc.invalidateQueries({ queryKey: ["all-sessions"] }); };

  const endOne = async () => {
    if (!end) return;
    try { await api.endSession(end.id); done("Device signed out", end.name || end.username); } catch (e) { failed(errText(e)); }
    setEnd(null);
    refresh();
  };

  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader
          title="Users"
          description="Admins can do everything, in every branch. Staff work in one branch only: they see and record that branch's stock, and can't import, change opening stock, delete entries or manage users. Accounts can only compare the GST files."
          actions={<Button size="sm" onClick={() => setAdding(true)}><Plus />Add user</Button>}
        />
        {users.isPending ? <Loading /> : users.isError ? <ErrorState error={users.error} onRetry={() => users.refetch()} /> : users.data.length === 0 ? (
          <EmptyState icon={UsersIcon} title="No users" />
        ) : (
          <Table stack>
            <THead>
              <tr><TH>Name</TH><TH className="w-40">Username</TH><TH className="w-24">Role</TH><TH className="w-32">Branch</TH><TH className="w-28">Status</TH><TH className="w-40">Last active</TH><TH className="w-20" /></tr>
            </THead>
            <TBody>
              {users.data.map((u) => (
                <TR key={u.id} className={u.active ? "" : "text-slate-400"}>
                  <TD cell="title" className="font-medium">{u.name}{u.id === me.id && <Badge className="ml-2">You</Badge>}</TD>
                  <TD cell="plain" className="font-mono text-[12px]">{u.username}</TD>
                  <TD cell="plain">{u.role === "admin" ? <Badge tone="blue">Admin</Badge> : u.role === "viewer" ? <Badge tone="amber">View only</Badge> : u.role === "accounts" ? <Badge tone="in">Accounts</Badge> : <Badge>Staff</Badge>}</TD>
                  <TD label="Branch" className={u.role !== "staff" && !u.branch ? "text-slate-500" : "font-medium"}>{u.role === "accounts" ? "No stock access" : u.role !== "staff" && !u.branch ? "All branches" : u.branch || "Not set"}</TD>
                  <TD cell="plain">{u.active ? (u.sessions > 0 ? <Badge tone="in">Signed in{u.sessions > 1 ? ` ×${u.sessions}` : ""}</Badge> : <span className="text-slate-500">Signed out</span>) : <Badge tone="amber">Switched off</Badge>}</TD>
                  <TD label="Last active" className="tabular text-slate-600">{when(u.last_seen)}</TD>
                  <TD align="right" cell="corner"><Button variant="ghost" size="sm" onClick={() => setEditing(u)}>Edit</Button></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Card className="overflow-hidden">
        <CardHeader title="Active sessions" description="Everyone who is signed in right now, on every device." />
        {sessions.isPending ? <Loading /> : sessions.isError ? <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} /> : (
          <SessionsTable rows={sessions.data} showUser onEnd={setEnd} />
        )}
      </Card>
      <AddUserDialog open={adding} onOpenChange={setAdding} onSaved={refresh} />
      <EditUserDialog user={editing} isSelf={editing?.id === me.id} onClose={() => setEditing(null)} onSaved={refresh} />
      <ConfirmDialog open={!!end} onOpenChange={(v) => !v && setEnd(null)} title="Sign out this session?" confirmLabel="Sign out" onConfirm={endOne}>
        {end && <><b>{end.name || end.username}</b> on {device(end.user_agent)} will have to sign in again. Anything they had scanned but not confirmed stays on their screen.</>}
      </ConfirmDialog>
    </>
  );
}

const ROLE_OPTIONS = [{ value: "staff", label: "Staff" }, { value: "viewer", label: "View only" }, { value: "accounts", label: "Accounts" }, { value: "admin", label: "Admin" }];

/** Staff work in one branch; admins in all of them; view only sees all, or one. */
function BranchField({ role, value, onChange, disabled }: { role: Role; value: string; onChange: (b: string) => void; disabled?: boolean }) {
  const { branches } = useAuth();
  return (
    <Field label="Branch" hint={role === "staff" ? "They only see and record this branch's stock." : role === "viewer" ? "Can only look at products and stock. Safe to share; only an admin can change its password." : role === "accounts" ? "Can only compare the GST files." : undefined}>
      {role === "admin" ? (
        <div className="flex h-8.5 items-center text-[13px] text-slate-500">All branches (admins choose)</div>
      ) : role === "accounts" ? (
        <div className="flex h-8.5 items-center text-[13px] text-slate-500">No stock access</div>
      ) : (
        <Select ariaLabel="Branch" value={value} onValueChange={onChange}
          options={[...(role === "viewer" ? [{ value: "", label: "All branches" }] : value ? [] : [{ value: "", label: "Choose a branch…" }]), ...branches.map((b) => ({ value: b, label: b }))]} className={disabled ? "pointer-events-none opacity-50" : ""} />
      )}
    </Field>
  );
}

function AddUserDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; onSaved: () => void }) {
  const [name, setName] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<Role>("staff");
  const [branch, setBranch] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) { setName(""); setUsername(""); setPassword(""); setRole("staff"); setBranch(""); setError(""); } }, [open]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.addUser({ name, username: username.trim(), password, role, branch: role === "admin" || role === "accounts" ? "" : branch });
      done("User added", username.trim());
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(errText(err)); failed(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add user" description={role === "viewer" ? "One login that everyone can share. Give them the username and password." : "Give them the username and password; they can change the password after signing in."}>
        <form onSubmit={save}>
          <DialogBody>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Ravi" /></Field>
              <Field label="Username"><Input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" /></Field>
              <Field label="Password" hint="At least 8 characters, and not an easy one like vikas123."><Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></Field>
              <Field label="Role"><Select ariaLabel="Role" value={role} onValueChange={(v) => setRole(v as Role)} options={ROLE_OPTIONS} /></Field>
              <BranchField role={role} value={branch} onChange={setBranch} />
            </div>
            {error && <Callout tone="error">{error}</Callout>}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || !username.trim() || password.length < 8 || (role === "staff" && !branch)}>Add user</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({ user, isSelf, onClose, onSaved }: { user: UserRow | null; isSelf: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = React.useState("");
  const [role, setRole] = React.useState<Role>("staff");
  const [branch, setBranch] = React.useState("");
  const [active, setActive] = React.useState(true);
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [askRemove, setAskRemove] = React.useState(false);
  React.useEffect(() => {
    setAskRemove(false);
    if (user) { setName(user.name); setRole(user.role); setBranch(user.branch); setActive(user.active); setPassword(""); setError(""); }
  }, [user]);
  if (!user) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.updateUser(user.id, {
        name,
        role: role !== user.role ? role : undefined,
        branch: role !== "admin" && role !== "accounts" && branch !== user.branch ? branch : undefined,
        active: active !== user.active ? active : undefined,
        password: password || undefined,
      });
      done("User updated", user.username);
      onClose();
      onSaved();
    } catch (err) {
      setError(errText(err)); failed(errText(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api.removeUser(user.id);
      done("User removed", user.username);
      onClose();
      onSaved();
    } catch (err) {
      setAskRemove(false);
      setError(errText(err)); failed(errText(err));
    } finally {
      setBusy(false);
    }
  };
  const moved = role === user.role ? role !== "admin" && role !== "accounts" && branch !== user.branch
    : [role, user.role].some((r) => r === "viewer" || r === "accounts");
  const signsOut = (!active && user.active) || !!password || moved;
  if (askRemove)
    return (
      <ConfirmDialog open onOpenChange={setAskRemove} title={`Remove ${user.name || user.username}?`} confirmLabel="Remove user" tone="danger" onConfirm={remove} busy={busy}>
        The account <b>{user.username}</b> is deleted and signed out on every device. This can't be undone. Stock entries and counts they made stay as they are. To stop them signing in only for a while, choose Switched off instead.
      </ConfirmDialog>
    );
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={`Edit ${user.username}`}>
        <form onSubmit={save}>
          <DialogBody>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Role">
                <Select ariaLabel="Role" value={role} onValueChange={(v) => setRole(v as Role)} options={ROLE_OPTIONS} className={isSelf ? "pointer-events-none opacity-50" : ""} />
              </Field>
              <BranchField role={role} value={branch} onChange={setBranch} />
              <div />
              <Field label="New password" hint="Leave empty to keep the current one.">
                <Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" />
              </Field>
              <Field label="Account">
                <Select ariaLabel="Account status" value={active ? "on" : "off"} onValueChange={(v) => setActive(v === "on")}
                  options={[{ value: "on", label: "Can sign in" }, { value: "off", label: "Switched off" }]} className={isSelf ? "pointer-events-none opacity-50" : ""} />
              </Field>
            </div>
            {isSelf && <p className="text-[12px] text-slate-500">You can't change your own role or switch off your own account.</p>}
            {signsOut && <Callout tone="warn">{user.name || user.username} will be signed out on every device.</Callout>}
            {error && <Callout tone="error">{error}</Callout>}
          </DialogBody>
          <DialogFooter>
            {!isSelf && <Button type="button" variant="outline" className="mr-auto text-out hover:bg-out-soft hover:text-out" onClick={() => setAskRemove(true)}>Remove user</Button>}
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || (!!password && password.length < 8) || (role === "staff" && !branch)}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
