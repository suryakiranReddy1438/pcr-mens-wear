import { useEffect, useMemo, useState } from "react";
import { RefreshCw, RotateCcw, Link2 } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { money } from "../data";

type SaleItem = { id:string; sku_snapshot:string; product_name_snapshot:string; size_snapshot:string|null; colour_snapshot:string|null; quantity:number; unit_price:number; line_total:number };
type Sale = { id:string; invoice_number:string; customer_name:string|null; total_amount:number; status:string; channel:string; sold_at:string; sale_items:SaleItem[] };
type ReturnRecord = { id:string; return_number:string; original_sale_id:string; return_type:string; refund_amount:number; exchange_credit_amount:number; status:string; replacement_sale_id:string|null; processed_at:string };
type ReturnQty = { sale_item_id:string; quantity:number };

export default function ReturnsManagement({currentRole}:{currentRole:string}) {
 const [sales,setSales]=useState<Sale[]>([]);
 const [returns,setReturns]=useState<ReturnRecord[]>([]);
 const [returned,setReturned]=useState<ReturnQty[]>([]);
 const [saleId,setSaleId]=useState("");
 const [returnNumber,setReturnNumber]=useState("");
 const [returnType,setReturnType]=useState("refund");
 const [quantities,setQuantities]=useState<Record<string,number>>({});
 const [refundMethod,setRefundMethod]=useState("cash");
 const [reference,setReference]=useState("");
 const [notes,setNotes]=useState("");
 const [replacement,setReplacement]=useState("");
 const [linkReturn,setLinkReturn]=useState("");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [message,setMessage]=useState("");
 const canProcess=["owner","manager","sales"].includes(currentRole);
 const selectedSale=sales.find(s=>s.id===saleId);
 const pendingExchanges=returns.filter(r=>r.return_type==="exchange" && r.status==="exchange_pending");

 async function load(){
  if(!supabase){setLoading(false);return;}
  setLoading(true);
  const [s,r,i]=await Promise.all([
   supabase.from("sales").select("id,invoice_number,customer_name,total_amount,status,channel,sold_at,sale_items(id,sku_snapshot,product_name_snapshot,size_snapshot,colour_snapshot,quantity,unit_price,line_total)").order("sold_at",{ascending:false}).limit(200),
   supabase.from("customer_returns").select("id,return_number,original_sale_id,return_type,refund_amount,exchange_credit_amount,status,replacement_sale_id,processed_at").order("processed_at",{ascending:false}).limit(100),
   supabase.from("customer_return_items").select("sale_item_id,quantity")
  ]);
  if(s.error)setMessage("Invoices could not load: "+s.error.message);else setSales((s.data??[]) as unknown as Sale[]);
  if(r.error)setMessage("Return history could not load: "+r.error.message);else setReturns((r.data??[]) as ReturnRecord[]);
  if(i.error)setMessage("Returned quantities could not load: "+i.error.message);else setReturned((i.data??[]) as ReturnQty[]);
  setLoading(false);
 }
 useEffect(()=>{void load();},[]);
 const selectedReturnable=useMemo(()=>selectedSale?.sale_items.map(item=>{
  const already=returned.filter(x=>x.sale_item_id===item.id).reduce((n,x)=>n+x.quantity,0);
  return {...item,remaining:Math.max(0,item.quantity-already)};
 })??[],[selectedSale,returned]);
 const pendingSaleChoices=sales.filter(s=>s.channel==="in_store"&&s.status==="completed" && s.id!==returns.find(r=>r.id===linkReturn)?.original_sale_id);

 function newReturnNumber(){return "PCR-RET-"+Date.now().toString().slice(-8);}
 async function submitReturn(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault(); if(!supabase||!canProcess||!selectedSale)return;
  const lines=selectedReturnable.filter(x=>(quantities[x.id]??0)>0).map(x=>({sale_item_id:x.id,quantity:quantities[x.id]}));
  if(!lines.length){setMessage("Select at least one item and return quantity.");return;}
  setSaving(true);setMessage("");
  const {data,error}=await supabase.rpc("create_customer_return",{
   p_return_number:returnNumber.trim(),p_sale_id:saleId,p_return_type:returnType,p_lines:lines,
   p_refund_method:returnType==="refund"?refundMethod:null,
   p_refund_reference:returnType==="refund"?reference:null,p_notes:notes||null
  });
  if(error)setMessage("Return not completed: "+error.message);
  else{
   setMessage(returnType==="refund"
    ?"Return "+data.return_number+" completed. Refund "+money(Number(data.refund_amount))+". Returned garments are in Inspection."
    :"Exchange "+data.return_number+" recorded. Exchange credit "+money(Number(data.exchange_credit_amount))+". Returned garments are in Inspection; link the replacement invoice below.");
   setReturnNumber("");setQuantities({});setNotes("");setReference("");setSaleId("");
   await load();
  }
  setSaving(false);
 }
 async function submitLink(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(!supabase||!linkReturn||!replacement)return;
  setSaving(true);setMessage("");
  const {data,error}=await supabase.rpc("link_exchange_replacement_sale",{p_return_id:linkReturn,p_replacement_sale_id:replacement});
  if(error)setMessage("Exchange invoice not linked: "+error.message);
  else{setMessage("Replacement invoice linked. Exchange credit: "+money(Number(data.exchange_credit_amount))+".");setLinkReturn("");setReplacement("");await load();}
  setSaving(false);
 }
 if(!isSupabaseConfigured)return <div className="panel pcr-empty">Connect the PCR Development database to manage returns.</div>;
 return <div className="returns-page">
  <div className="heading"><div><label>AFTER-SALES MANAGEMENT</label><h1>Returns & Exchanges</h1><p>Original invoice traceability and inspection-first stock handling.</p></div><button className="filter" onClick={()=>void load()}><RefreshCw size={14}/> Refresh</button></div>
  {message&&<div className="product-message" role="status">{message}</div>}
  <div className="purchase-summary">
   <div className="metric"><div className="metatop"><span>RECENT RETURNS</span><i><RotateCcw size={16}/></i></div><strong>{returns.length}</strong><small>Latest 100 records</small></div>
   <div className="metric"><div className="metatop"><span>PENDING EXCHANGES</span><i><Link2 size={16}/></i></div><strong>{pendingExchanges.length}</strong><small>Replacement invoice not linked</small></div>
   <div className="metric"><div className="metatop"><span>RETURNED UNITS</span><i><RotateCcw size={16}/></i></div><strong>{returned.reduce((n,x)=>n+x.quantity,0)}</strong><small>All returned units enter Inspection</small></div>
  </div>
  <section className="panel return-panel">
   <div className="panelhead"><div><h2>Process a customer return</h2><p>Find the original invoice, choose items and quantities, then record refund or exchange credit.</p></div></div>
   {!canProcess?<p className="pcr-empty">Your role does not have permission to process customer returns.</p>:<form className="return-form" onSubmit={submitReturn}>
    <div className="return-grid">
     <label>Original invoice<select required value={saleId} onChange={e=>{setSaleId(e.target.value);setQuantities({});}}><option value="">Select invoice</option>{sales.filter(s=>s.channel==="in_store"&&s.status!=="cancelled"&&s.sale_items?.length).map(s=><option key={s.id} value={s.id}>{s.invoice_number} · {new Date(s.sold_at).toLocaleDateString()} · {money(Number(s.total_amount))} · {s.status}</option>)}</select></label>
     <label>Return number<input required value={returnNumber} onChange={e=>setReturnNumber(e.target.value)} placeholder="PCR-RET-0001"/><button type="button" className="link return-generate" onClick={()=>setReturnNumber(newReturnNumber())}>Generate number</button></label>
     <label>Transaction type<select value={returnType} onChange={e=>setReturnType(e.target.value)}><option value="refund">Return & refund</option><option value="exchange">Exchange credit</option></select></label>
     {returnType==="refund"?<label>Refund method<select value={refundMethod} onChange={e=>setRefundMethod(e.target.value)}><option value="cash">Cash</option><option value="physical_upi">UPI at store</option><option value="card">Card</option></select></label>:<div className="return-policy">Exchange credit is tracked against the original invoice. Linking the replacement invoice is an audit reference; automatic credit deduction and settlement of any difference are not yet implemented.</div>}
    </div>
    {selectedSale&&<div className="return-items"><div className="variant-heading"><b>Items on {selectedSale.invoice_number}</b><span>Enter quantities to return</span></div>
     {selectedReturnable.map(item=><div className="return-item" key={item.id}><div><b>{item.product_name_snapshot}</b><small>{item.sku_snapshot} · {[item.size_snapshot,item.colour_snapshot].filter(Boolean).join(" / ")||"Standard"} · Sold {item.quantity} · Remaining {item.remaining}</small></div><div><small>{money(Number(item.unit_price))}/unit</small><input aria-label={"Return quantity for "+item.sku_snapshot} type="number" min="0" max={item.remaining} value={quantities[item.id]??0} disabled={item.remaining===0} onChange={e=>setQuantities(old=>({...old,[item.id]:Math.max(0,Math.min(item.remaining,Number(e.target.value)||0))}))}/></div></div>)}
    </div>}
    {returnType==="refund"&&<div className="return-grid"><label>Refund reference (optional)<input value={reference} onChange={e=>setReference(e.target.value)} placeholder="UPI / card reference"/></label><label>Notes (optional)<input value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Reason / condition reported"/></label></div>}
    {returnType==="exchange"&&<label className="return-notes">Exchange notes (optional)<input value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Reason / exchange details"/></label>}
    <div className="return-policy">Stock control: returned items are automatically placed in Inspection. Use Inventory → Quality Transfer after checking the garment to move it to Sellable or Damaged.</div>
    <div className="purchase-buttons"><button className="goldbtn" type="submit" disabled={saving||!saleId||!returnNumber.trim()}>{saving?"Processing…":returnType==="refund"?"Process return & refund":"Record exchange credit"}</button></div>
   </form>}
  </section>
  {pendingExchanges.length>0&&<section className="panel return-panel"><div className="panelhead"><div><h2>Link replacement invoice</h2><p>Connect a completed replacement POS invoice to its pending exchange record.</p></div></div><form className="return-grid" onSubmit={submitLink}>
   <label>Pending exchange<select required value={linkReturn} onChange={e=>{setLinkReturn(e.target.value);setReplacement("");}}><option value="">Select exchange</option>{pendingExchanges.map(r=><option key={r.id} value={r.id}>{r.return_number} · Credit {money(Number(r.exchange_credit_amount))}</option>)}</select></label>
   <label>Replacement invoice<select required value={replacement} onChange={e=>setReplacement(e.target.value)}><option value="">Select completed invoice</option>{pendingSaleChoices.map(s=><option key={s.id} value={s.id}>{s.invoice_number} · {money(Number(s.total_amount))}</option>)}</select></label>
   <div className="purchase-buttons return-link-button"><button className="goldbtn" type="submit" disabled={saving||!linkReturn||!replacement}>Link replacement invoice</button></div>
  </form></section>}
  <section className="panel catalogue"><div className="panelhead"><div><h2>Return history</h2><p>Refunds, exchange credits and replacement invoice references.</p></div></div>
   {loading?<p className="pcr-empty">Loading returns…</p>:returns.length===0?<p className="pcr-empty">No customer returns recorded.</p>:<div className="tablewrap"><table><thead><tr><th>RETURN</th><th>ORIGINAL INVOICE</th><th>TYPE</th><th>REFUND / CREDIT</th><th>REPLACEMENT</th><th>STATUS</th><th>DATE</th></tr></thead><tbody>{returns.map(r=><tr key={r.id}><td><b>{r.return_number}</b></td><td>{sales.find(s=>s.id===r.original_sale_id)?.invoice_number??"Invoice"}</td><td>{r.return_type}</td><td>{money(Number(r.refund_amount||r.exchange_credit_amount))}</td><td>{sales.find(s=>s.id===r.replacement_sale_id)?.invoice_number??"—"}</td><td><span className={"status "+(r.status==="exchange_pending"?"amber":"green")}>{r.status.replace("_"," ")}</span></td><td>{new Date(r.processed_at).toLocaleDateString()}</td></tr>)}</tbody></table></div>}
  </section>
 </div>;
}
