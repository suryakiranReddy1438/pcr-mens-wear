import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Copy, RefreshCw, ShieldCheck, UserPlus, Users } from "lucide-react";
import { supabase } from "../lib/supabase";

type Role = "manager" | "sales" | "stock";
type Staff = { user_id: string; display_name: string | null; role: "owner" | Role; is_active: boolean; created_at: string };

export default function StaffManagement({ currentRole }: { currentRole: string }) {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("sales");
  const [message, setMessage] = useState("");
  const [createdId, setCreatedId] = useState("");

  async function loadStaff() {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase.from("staff_profiles")
      .select("user_id,display_name,role,is_active,created_at")
      .order("created_at", { ascending: true });
    if (error) setMessage("Could not load staff accounts: " + error.message);
    else setStaff((data ?? []) as Staff[]);
    setLoading(false);
  }

  useEffect(() => { void loadStaff(); }, []);

  async function createStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setSaving(true); setMessage(""); setCreatedId("");
    const { data, error } = await supabase.functions.invoke("create-staff-user", {
      body: { displayName, email, password, role },
    });
    if (error || data?.error) {
      setMessage(data?.error ?? error?.message ?? "Staff account could not be created.");
    } else {
      setMessage("Staff account created. Share the login email and temporary password securely with the employee.");
      setCreatedId(data.staff.userId);
      setDisplayName(""); setEmail(""); setPassword(""); setRole("sales");
      await loadStaff();
    }
    setSaving(false);
  }

  if (currentRole !== "owner") return <div className="staff-page"><h1>Staff access</h1><p>Only the PCR Owner can create or manage staff accounts.</p></div>;

  return <div className="staff-page">
    <div className="heading"><div><label>TEAM & ACCESS CONTROL</label><h1>Staff access</h1><p>Create staff logins and assign their work role. Employees cannot register themselves.</p></div><button className="filter" onClick={() => void loadStaff()}><RefreshCw size={14}/> Refresh</button></div>
    <div className="staff-grid">
      <section className="panel staff-panel">
        <div className="panelhead"><div><h2><UserPlus size={15}/> Create staff account</h2><p>Owner-only account creation</p></div><ShieldCheck size={20}/></div>
        <form className="staff-form" onSubmit={createStaff}>
          <label>Employee full name<input required maxLength={100} value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Enter employee name"/></label>
          <label>Login email address<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder="employee@example.com"/></label>
          <label>Temporary password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 12 characters"/><small>Set a unique temporary password and share it privately with the employee.</small></label>
          <label>Assign role<select value={role} onChange={e=>setRole(e.target.value as Role)}><option value="sales">Sales — POS and customer sales</option><option value="stock">Stock — inventory operations</option><option value="manager">Manager — operational management</option></select></label>
          <div className="staff-note">The system generates the unique User ID automatically. Owner access cannot be assigned here.</div>
          <button className="goldbtn" type="submit" disabled={saving}>{saving ? "Creating account…" : "Create staff login"}</button>
        </form>
        {message && <div className={createdId ? "staff-success" : "auth-error"} role="status">{message}</div>}
        {createdId && <div className="staff-id"><span><b>New staff User ID</b><code>{createdId}</code></span><button type="button" onClick={() => void navigator.clipboard?.writeText(createdId)} aria-label="Copy User ID"><Copy size={15}/></button></div>}
      </section>
      <section className="panel staff-panel">
        <div className="panelhead"><div><h2><Users size={15}/> Existing staff</h2><p>Accounts registered for PCR Mens Wear</p></div><b className="count">{staff.length}</b></div>
        {loading ? <p className="staff-empty">Loading staff…</p> : staff.length === 0 ? <p className="staff-empty">No staff accounts found.</p> : <div className="staff-list">{staff.map(person=><div className="staff-person" key={person.user_id}><div className="staff-avatar">{(person.display_name || "S").slice(0,1).toUpperCase()}</div><span><b>{person.display_name || "PCR Staff"}</b><small>{person.role.toUpperCase()} · {person.is_active ? "Active" : "Inactive"}</small><code>{person.user_id}</code></span><i className={person.is_active ? "staff-active" : "staff-inactive"}>{person.is_active ? "Active" : "Inactive"}</i></div>)}</div>}
      </section>
    </div>
  </div>;
}
