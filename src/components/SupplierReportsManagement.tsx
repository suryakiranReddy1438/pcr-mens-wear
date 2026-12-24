import { useEffect, useMemo, useState } from "react";
import { CalendarDays, RefreshCw, TrendingUp, Wallet, Truck, AlertTriangle, Download } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

type Payment = { id: string; payment_number: string; payment_date: string; amount: number; payment_method: string; reference_number: string | null; supplier_bill_id: string };
type Bill = {
  id: string; supplier_id: string; bill_number: string; bill_date: string; due_date: string | null;
  bill_amount: number; status: string; suppliers: { name: string } | null;
  supplier_payments: { id: string; payment_number: string; payment_date: string; amount: number; payment_method: string; reference_number: string | null }[];
  goods_receipts: { receipt_number: string; supplier_invoice_number: string | null; received_date: string; purchase_orders: { po_number: string } | null } | null;
};
type SupplierRow = { id: string; name: string; bills: number; purchases: number; paid: number; outstanding: number; lastBill: string };

const money = (value: number) => "₹" + value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateLabel = (value: string) => new Date(value + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const daysBetween = (a: string, b: string) => Math.floor((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);

export default function SupplierReportsManagement() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [period, setPeriod] = useState("365");
  const [supplierId, setSupplierId] = useState("all");
  const [refreshedAt, setRefreshedAt] = useState("");

  async function load() {
    if (!supabase) { setLoading(false); return; }
    setLoading(true); setMessage("");
    const [b, p] = await Promise.all([
      supabase.from("supplier_bills").select("id,supplier_id,bill_number,bill_date,due_date,bill_amount,status,suppliers(name),supplier_payments(id,payment_number,payment_date,amount,payment_method,reference_number),goods_receipts(receipt_number,supplier_invoice_number,received_date,purchase_orders(po_number))").order("bill_date", { ascending: false }).limit(2000),
      supabase.from("supplier_payments").select("id,payment_number,payment_date,amount,payment_method,reference_number,supplier_bill_id").order("payment_date", { ascending: false }).limit(2000)
    ]);
    if (b.error || p.error) setMessage("Some supplier report data could not be loaded: " + [b.error?.message, p.error?.message].filter(Boolean).join(" · "));
    if (!b.error) setBills((b.data ?? []) as unknown as Bill[]);
    if (!p.error) setPayments((p.data ?? []) as Payment[]);
    setRefreshedAt(new Date().toLocaleString("en-IN"));
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  const filteredBills = useMemo(() => {
    const cutoff = period === "all" ? "" : new Date(Date.now() - Number(period) * 86400000).toISOString().slice(0, 10);
    return bills.filter(b => (!cutoff || b.bill_date >= cutoff) && (supplierId === "all" || b.supplier_id === supplierId));
  }, [bills, period, supplierId]);
  const filteredPayments = useMemo(() => {
    const cutoff = period === "all" ? "" : new Date(Date.now() - Number(period) * 86400000).toISOString().slice(0, 10);
    return payments.filter(p => (!cutoff || p.payment_date >= cutoff) && (supplierId === "all" || bills.some(b => b.id === p.supplier_bill_id && b.supplier_id === supplierId)));
  }, [payments, bills, period, supplierId]);

  const rows = useMemo<SupplierRow[]>(() => {
    const map = new Map<string, SupplierRow>();
    filteredBills.forEach(b => {
      const row = map.get(b.supplier_id) ?? { id: b.supplier_id, name: b.suppliers?.name ?? "Supplier", bills: 0, purchases: 0, paid: 0, outstanding: 0, lastBill: b.bill_date };
      const paid = (b.supplier_payments ?? []).reduce((n, p) => n + Number(p.amount), 0);
      row.bills += 1; row.purchases += Number(b.bill_amount); row.paid += paid;
      row.outstanding += Math.max(0, Number(b.bill_amount) - paid);
      if (b.bill_date > row.lastBill) row.lastBill = b.bill_date;
      map.set(b.supplier_id, row);
    });
    return [...map.values()].sort((a, b) => b.purchases - a.purchases);
  }, [filteredBills]);

  const totals = useMemo(() => ({
    purchases: filteredBills.reduce((n, b) => n + Number(b.bill_amount), 0),
    paid: filteredBills.reduce((n, b) => n + (b.supplier_payments ?? []).reduce((m, p) => m + Number(p.amount), 0), 0),
    outstanding: filteredBills.reduce((n, b) => n + Math.max(0, Number(b.bill_amount) - (b.supplier_payments ?? []).reduce((m, p) => m + Number(p.amount), 0)), 0),
    overdue: filteredBills.reduce((n, b) => {
      const due = b.due_date ? daysBetween(b.due_date, new Date().toISOString().slice(0, 10)) : 0;
      const balance = Math.max(0, Number(b.bill_amount) - (b.supplier_payments ?? []).reduce((m, p) => m + Number(p.amount), 0));
      return n + (due > 0 ? balance : 0);
    }, 0)
  }), [filteredBills]);

  const ageing = useMemo(() => {
    const result = { d1_30: 0, d31_60: 0, d61plus: 0, noDueDate: 0, notDue: 0 };
    const today = new Date().toISOString().slice(0, 10);
    filteredBills.forEach(b => {
      const balance = Math.max(0, Number(b.bill_amount) - (b.supplier_payments ?? []).reduce((n, p) => n + Number(p.amount), 0));
      if (!balance) return;
      if (!b.due_date) result.noDueDate += balance;
      else {
        const days = daysBetween(b.due_date, today);
        if (days <= 0) result.notDue += balance;
        else if (days <= 30) result.d1_30 += balance;
        else if (days <= 60) result.d31_60 += balance;
        else result.d61plus += balance;
      }
    });
    return result;
  }, [filteredBills]);

  const trend = useMemo(() => {
    const months: { key: string; label: string; purchases: number; paid: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.toISOString().slice(0, 7);
      months.push({ key, label: d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }), purchases: 0, paid: 0 });
    }
    const lookup = new Map(months.map(m => [m.key, m]));
    filteredBills.forEach(b => { const m = lookup.get(b.bill_date.slice(0, 7)); if (m) m.purchases += Number(b.bill_amount); });
    filteredPayments.forEach(p => { const m = lookup.get(p.payment_date.slice(0, 7)); if (m) m.paid += Number(p.amount); });
    return months;
  }, [filteredBills, filteredPayments]);
  const maxTrend = Math.max(1, ...trend.flatMap(m => [m.purchases, m.paid]));
  const supplierOptions = useMemo(() => [...new Map(bills.map(b => [b.supplier_id, { id: b.supplier_id, name: b.suppliers?.name ?? "Supplier" }])).values()].sort((a, b) => a.name.localeCompare(b.name)), [bills]);
  const paymentHistory = [...filteredPayments].sort((a, b) => b.payment_date.localeCompare(a.payment_date)).slice(0, 30);
  const billById = new Map(bills.map(b => [b.id, b]));

  function exportCsv() {
    const header = ["Supplier", "Bill number", "Bill date", "Due date", "Bill value", "Paid", "Outstanding", "Status"];
    const lines = filteredBills.map(b => {
      const paid = (b.supplier_payments ?? []).reduce((n, p) => n + Number(p.amount), 0);
      return [b.suppliers?.name ?? "Supplier", b.bill_number, b.bill_date, b.due_date ?? "", Number(b.bill_amount).toFixed(2), paid.toFixed(2), Math.max(0, Number(b.bill_amount) - paid).toFixed(2), b.status];
    });
    const csv = [header, ...lines].map(row => row.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a"); a.href = url; a.download = "pcr-supplier-report.csv"; a.click(); URL.revokeObjectURL(url);
  }

  if (!isSupabaseConfigured) return <div className="panel pcr-empty"><h2>Connect the PCR database</h2><p>Supplier reports require the shared PCR database connection.</p></div>;

  return <div className="supplier-reports-page">
    <div className="heading"><div><label>SUPPLIER PERFORMANCE & PAYABLES</label><h1>Supplier Reports</h1><p>Purchase value, payment movement and outstanding balances from posted supplier bills.</p></div><div className="product-actions"><button className="filter" onClick={() => void load()}><RefreshCw size={14}/> Refresh</button><button className="goldbtn" onClick={exportCsv} disabled={!filteredBills.length}><Download size={14}/> Export CSV</button></div></div>
    <div className="supplier-report-filters">
      <label><CalendarDays size={14}/> Period<select value={period} onChange={e => setPeriod(e.target.value)}><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option><option value="all">All time</option></select></label>
      <label><Truck size={14}/> Supplier<select value={supplierId} onChange={e => setSupplierId(e.target.value)}><option value="all">All suppliers</option>{supplierOptions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {refreshedAt && <small>Updated {refreshedAt}</small>}
    </div>
    {message && <div className="product-message" role="status">{message}</div>}
    <div className="purchase-summary supplier-report-summary">
      <div className="metric"><div className="metatop"><span>POSTED PURCHASES</span><i><Truck size={16}/></i></div><strong>{money(totals.purchases)}</strong><small>{filteredBills.length} supplier bills in period</small></div>
      <div className="metric"><div className="metatop"><span>PAYMENTS RECORDED</span><i><Wallet size={16}/></i></div><strong>{money(totals.paid)}</strong><small>Payments against selected bills</small></div>
      <div className="metric"><div className="metatop"><span>OUTSTANDING</span><i><TrendingUp size={16}/></i></div><strong>{money(totals.outstanding)}</strong><small>Unpaid balance of selected bills</small></div>
      <div className="metric"><div className="metatop"><span>OVERDUE PAYABLES</span><i><AlertTriangle size={16}/></i></div><strong>{money(totals.overdue)}</strong><small>Only bills with an explicit past due date</small></div>
    </div>
    <section className="panel supplier-report-panel"><div className="panelhead"><div><h2>Purchase & payment trend</h2><p>Monthly posted bill values compared with payments recorded in the same month.</p></div></div>
      {loading ? <p className="pcr-empty">Loading supplier analytics…</p> : <div className="supplier-trend">{trend.map(m => <div className="supplier-trend-month" key={m.key}><div className="supplier-trend-bars"><div title={"Purchases " + money(m.purchases)} style={{ height: Math.max(3, m.purchases / maxTrend * 100) + "%" }} /><div title={"Payments " + money(m.paid)} style={{ height: Math.max(3, m.paid / maxTrend * 100) + "%" }} /></div><b>{m.label}</b><small>{money(m.purchases)}</small></div>)}</div>}
      <div className="supplier-trend-legend"><span><i className="purchase-legend" /> Posted purchases</span><span><i className="payment-legend" /> Payments recorded</span></div>
    </section>
    <div className="supplier-report-grid">
      <section className="panel supplier-report-panel"><div className="panelhead"><div><h2>Supplier-wise summary</h2><p>Ranked by posted purchase value.</p></div><b className="count">{rows.length}</b></div>
        {loading ? <p className="pcr-empty">Loading…</p> : rows.length === 0 ? <p className="pcr-empty">No supplier bills found for this filter.</p> : <div className="tablewrap"><table><thead><tr><th>SUPPLIER</th><th>BILLS</th><th>PURCHASES</th><th>PAID</th><th>OUTSTANDING</th></tr></thead><tbody>{rows.map(r => <tr key={r.id}><td><b>{r.name}</b><small className="muted">Last bill {dateLabel(r.lastBill)}</small></td><td>{r.bills}</td><td>{money(r.purchases)}</td><td>{money(r.paid)}</td><td><b>{money(r.outstanding)}</b></td></tr>)}</tbody></table></div>}
      </section>
      <section className="panel supplier-report-panel"><div className="panelhead"><div><h2>Outstanding ageing</h2><p>Age is calculated from the bill due date. Bills without a due date are kept separate.</p></div></div>
        <div className="supplier-ageing-list">
          {[["Not yet due",ageing.notDue],["1–30 days overdue",ageing.d1_30],["31–60 days overdue",ageing.d31_60],["61+ days overdue",ageing.d61plus],["No due date",ageing.noDueDate]].map(([label,value]) => <div className="supplier-ageing-row" key={String(label)}><span>{label}</span><b>{money(Number(value))}</b></div>)}
        </div>
      </section>
    </div>
    <section className="panel supplier-report-panel"><div className="panelhead"><div><h2>Payment history</h2><p>Latest 30 payments for the selected period and supplier.</p></div><b className="count">{filteredPayments.length}</b></div>
      {loading ? <p className="pcr-empty">Loading…</p> : paymentHistory.length === 0 ? <p className="pcr-empty">No supplier payments found for this filter.</p> : <div className="tablewrap"><table><thead><tr><th>PAYMENT REF</th><th>SUPPLIER / BILL</th><th>DATE</th><th>METHOD</th><th>REFERENCE</th><th>AMOUNT</th></tr></thead><tbody>{paymentHistory.map(p => { const bill = billById.get(p.supplier_bill_id); return <tr key={p.id}><td><b>{p.payment_number}</b></td><td>{bill?.suppliers?.name ?? "Supplier"}<small className="muted">{bill?.bill_number ?? "—"}</small></td><td>{dateLabel(p.payment_date)}</td><td>{p.payment_method.replaceAll("_"," ")}</td><td>{p.reference_number || "—"}</td><td><b>{money(Number(p.amount))}</b></td></tr>; })}</tbody></table></div>}
    </section>
    <section className="panel supplier-report-panel"><div className="panelhead"><div><h2>Posted purchase bills</h2><p>Each bill originates from a successfully posted goods receipt. Purchase orders alone are not counted as purchases.</p></div><b className="count">{filteredBills.length}</b></div>
      {loading ? <p className="pcr-empty">Loading…</p> : filteredBills.length === 0 ? <p className="pcr-empty">No posted purchase bills found.</p> : <div className="tablewrap"><table><thead><tr><th>SUPPLIER / BILL</th><th>RECEIPT</th><th>BILL DATE</th><th>DUE DATE</th><th>BILL VALUE</th><th>OUTSTANDING</th><th>STATUS</th></tr></thead><tbody>{filteredBills.map(b => { const paid = (b.supplier_payments ?? []).reduce((n,p) => n + Number(p.amount), 0); const balance = Math.max(0,Number(b.bill_amount)-paid); return <tr key={b.id}><td><b>{b.suppliers?.name ?? "Supplier"}</b><small className="muted">{b.bill_number}</small></td><td>{b.goods_receipts?.receipt_number ?? "—"}<small className="muted">{b.goods_receipts?.purchase_orders?.po_number ?? ""}</small></td><td>{dateLabel(b.bill_date)}</td><td>{b.due_date ? dateLabel(b.due_date) : "Not set"}</td><td>{money(Number(b.bill_amount))}</td><td><b>{money(balance)}</b></td><td><span className={"status " + (balance === 0 ? "green" : paid > 0 ? "amber" : "red")}>{balance === 0 ? "paid" : paid > 0 ? "partially paid" : "unpaid"}</span></td></tr>; })}</tbody></table></div>}
    </section>
    <p className="supplier-report-footnote">Reporting basis: posted goods-receipt bills and recorded supplier payments only. No draft purchase orders are treated as stock received or payable bills. Reports are read-only.</p>
  </div>;
}
