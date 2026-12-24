import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { ClipboardCheck, Plus, RefreshCw, Truck, PackageCheck, X, Wallet } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

type Supplier = { id: string; name: string; contact_person: string | null; phone: string | null; gstin: string | null; is_active: boolean };
type Variant = { id: string; sku: string; size: string | null; colour: string | null; latest_purchase_cost: number; purchase_cost: number; selling_price: number; products: { name: string } | null };
type POLine = { id: string; variant_id: string; ordered_quantity: number; received_quantity: number; unit_cost: number; product_variants: { sku: string; size: string | null; colour: string | null; products: { name: string } | null } | null };
type PurchaseOrder = { id: string; po_number: string; order_date: string; expected_date: string | null; status: string; suppliers: { name: string } | null; purchase_order_items: POLine[] };
type Receipt = { id: string; receipt_number: string; supplier_invoice_number: string | null; received_date: string; status: string; posted_at: string | null; purchase_orders: { po_number: string; suppliers: { name: string } | null } | null; goods_receipt_items: { accepted_quantity: number; quality: string }[] };\ntype SupplierBill = { id:string; supplier_id:string; bill_number:string; bill_date:string; due_date:string|null; bill_amount:number; status:string; suppliers:{name:string}|null; supplier_payments:{amount:number}[] };\ntype SupplierPayment = { id:string; payment_number:string; payment_date:string; amount:number; payment_method:string; reference_number:string|null; supplier_bill_id:string };
type DraftLine = { variant_id: string; quantity: string; unit_cost: string };
type ReceiveLine = { purchase_order_item_id: string; sku: string; product_name: string; remaining: number; accepted_quantity: string; quality: "sellable" | "inspection" | "damaged"; unit_cost: string };
const makeNumber = (prefix: string) => `${prefix}-${new Date().toISOString().slice(0,10).replaceAll("-","")}-${crypto.randomUUID().slice(0,6).toUpperCase()}`;

export default function PurchasesManagement({ currentRole }: { currentRole: string }) {
  const [suppliers,setSuppliers] = useState<Supplier[]>([]);
  const [variants,setVariants] = useState<Variant[]>([]);
  const [orders,setOrders] = useState<PurchaseOrder[]>([]);
  const [receipts,setReceipts] = useState<Receipt[]>([]);\n  const [bills,setBills] = useState<SupplierBill[]>([]);\n  const [payments,setPayments] = useState<SupplierPayment[]>([]);\n  const [payingBill,setPayingBill] = useState<SupplierBill|null>(null);\n  const [paymentAmount,setPaymentAmount] = useState("");\n  const [paymentDate,setPaymentDate] = useState(new Date().toISOString().slice(0,10));\n  const [paymentMethod,setPaymentMethod] = useState("bank_transfer");\n  const [paymentReference,setPaymentReference] = useState("");\n  const [paymentNotes,setPaymentNotes] = useState("");
  const [loading,setLoading] = useState(true);
  const [message,setMessage] = useState("");
  const [saving,setSaving] = useState(false);
  const [showSupplier,setShowSupplier] = useState(false);
  const [showOrder,setShowOrder] = useState(false);
  const [receiving,setReceiving] = useState<PurchaseOrder | null>(null);
  const [supplierName,setSupplierName] = useState("");
  const [contactPerson,setContactPerson] = useState("");
  const [phone,setPhone] = useState("");
  const [email,setEmail] = useState("");
  const [gstin,setGstin] = useState("");
  const [address,setAddress] = useState("");
  const [supplierNotes,setSupplierNotes] = useState("");
  const [supplierId,setSupplierId] = useState("");
  const [expectedDate,setExpectedDate] = useState("");
  const [poNotes,setPoNotes] = useState("");
  const [draftLines,setDraftLines] = useState<DraftLine[]>([{variant_id:"",quantity:"1",unit_cost:""}]);
  const [invoiceNumber,setInvoiceNumber] = useState("");
  const [receivedDate,setReceivedDate] = useState(new Date().toISOString().slice(0,10));
  const [receiveLines,setReceiveLines] = useState<ReceiveLine[]>([]);

  const canManage = currentRole === "owner" || currentRole === "manager";
  const canReceive = canManage || currentRole === "stock";

  async function load() {
    if (!supabase) { setLoading(false); return; }
    setLoading(true); setMessage("");
    const [s,v,o,r,b,p] = await Promise.all([
      supabase.from("suppliers").select("id,name,contact_person,phone,gstin,is_active").eq("is_active",true).order("name"),
      supabase.from("product_variants").select("id,sku,size,colour,latest_purchase_cost,purchase_cost,selling_price,products(name)").eq("is_active",true).order("sku"),
      supabase.from("purchase_orders").select("id,po_number,order_date,expected_date,status,suppliers(name),purchase_order_items(id,variant_id,ordered_quantity,received_quantity,unit_cost,product_variants(sku,size,colour,products(name)))").order("created_at",{ascending:false}),
      supabase.from("goods_receipts").select("id,receipt_number,supplier_invoice_number,received_date,status,posted_at,purchase_orders(po_number,suppliers(name)),goods_receipt_items(accepted_quantity,quality)").order("created_at",{ascending:false}).limit(30),\n      supabase.from("supplier_bills").select("id,supplier_id,bill_number,bill_date,due_date,bill_amount,status,suppliers(name),supplier_payments(amount)").order("bill_date",{ascending:false}).limit(500),\n      supabase.from("supplier_payments").select("id,payment_number,payment_date,amount,payment_method,reference_number,supplier_bill_id").order("payment_date",{ascending:false}).limit(500),
    ]);
    const errors = [s.error,v.error,o.error,r.error,b.error,p.error].filter(Boolean);
    if(errors.length) setMessage("Some purchasing data could not be loaded: "+errors.map(e=>e!.message).join(" · "));
    if(!s.error)setSuppliers((s.data??[]) as Supplier[]);
    if(!v.error)setVariants((v.data??[]) as unknown as Variant[]);
    if(!o.error)setOrders((o.data??[]) as unknown as PurchaseOrder[]);
    if(!r.error)setReceipts((r.data??[]) as unknown as Receipt[]);\n    if(!b.error)setBills((b.data??[]) as unknown as SupplierBill[]);\n    if(!p.error)setPayments((p.data??[]) as unknown as SupplierPayment[]);
    setLoading(false);
  }
  useEffect(()=>{void load();},[]);

  const variantOptions = useMemo(()=>variants.map(v=>({...v,label:`${v.products?.name??"Product"} · ${v.sku}${v.size?" · "+v.size:""}${v.colour?" · "+v.colour:""}`})),[variants]);

  async function recordPayment(e:FormEvent<HTMLFormElement>){\n    e.preventDefault();if(!supabase||!payingBill||!canManage)return;\n    const amount=Number(paymentAmount);if(!Number.isFinite(amount)||amount<=0){setMessage("Enter a valid payment amount.");return;}\n    setSaving(true);setMessage("");\n    const paymentNumber=makeNumber("PCR-SP");\n    const {error}=await supabase.rpc("record_supplier_payment",{p_payment_number:paymentNumber,p_supplier_bill_id:payingBill.id,p_payment_date:paymentDate,p_amount:amount,p_payment_method:paymentMethod,p_reference_number:paymentReference.trim()||null,p_notes:paymentNotes.trim()||null});\n    if(error)setMessage("Supplier payment was not recorded: "+error.message);else{setPayingBill(null);setPaymentAmount("");setPaymentReference("");setPaymentNotes("");await load();setMessage("Supplier payment "+paymentNumber+" recorded.");}\n    setSaving(false);\n  }\n\n  async function saveSupplier(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if(!supabase||!canManage)return;
    setSaving(true);setMessage("");
    const {error}=await supabase.from("suppliers").insert({name:supplierName.trim(),contact_person:contactPerson.trim()||null,phone:phone.trim()||null,email:email.trim()||null,gstin:gstin.trim().toUpperCase()||null,address:address.trim()||null,notes:supplierNotes.trim()||null});
    if(error)setMessage("Supplier could not be saved: "+error.message);
    else{setSupplierName("");setContactPerson("");setPhone("");setEmail("");setGstin("");setAddress("");setSupplierNotes("");setShowSupplier(false);await load();setMessage("Supplier saved.");}
    setSaving(false);
  }

  function updateDraftLine(index:number,field:keyof DraftLine,value:string){
    setDraftLines(old=>old.map((line,i)=>i===index?{...line,[field]:value}:line));
    if(field==="variant_id"){
      const selected=variants.find(v=>v.id===value);
      setDraftLines(old=>old.map((line,i)=>i===index?{...line,variant_id:value,unit_cost:String(selected?.latest_purchase_cost??selected?.purchase_cost??"")}:line));
    }
  }

  async function saveOrder(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); if(!supabase||!canManage)return;
    const lines=draftLines.map(l=>({variant_id:l.variant_id,ordered_quantity:Number(l.quantity),unit_cost:Number(l.unit_cost)}));
    if(!supplierId||lines.length===0||lines.some(l=>!l.variant_id||!Number.isInteger(l.ordered_quantity)||l.ordered_quantity<=0||!Number.isFinite(l.unit_cost)||l.unit_cost<0)){
      setMessage("Choose a supplier and enter a valid variant, whole-number quantity and non-negative unit cost for every line.");return;
    }
    if(new Set(lines.map(l=>l.variant_id)).size!==lines.length){setMessage("A variant can appear only once in a purchase order. Combine its quantity into one line.");return;}
    setSaving(true);setMessage("");
    const poNumber=makeNumber("PCR-PO");
    const {error}=await supabase.rpc("create_purchase_order",{
      p_po_number:poNumber,p_supplier_id:supplierId,p_expected_date:expectedDate||null,
      p_notes:poNotes.trim()||null,p_lines:lines
    });
    if(error){setMessage("Purchase order could not be created: "+error.message);setSaving(false);return;}
    setSupplierId("");setExpectedDate("");setPoNotes("");setDraftLines([{variant_id:"",quantity:"1",unit_cost:""}]);setShowOrder(false);
    await load();setMessage(`Purchase order ${poNumber} created. No stock has been added yet.`);setSaving(false);
  }

  function openReceive(po:PurchaseOrder){
    setReceiving(po);setInvoiceNumber("");setReceivedDate(new Date().toISOString().slice(0,10));
    setReceiveLines(po.purchase_order_items.filter(l=>l.received_quantity<l.ordered_quantity).map(l=>({
      purchase_order_item_id:l.id,sku:l.product_variants?.sku??"SKU",product_name:l.product_variants?.products?.name??"Product",
      remaining:l.ordered_quantity-l.received_quantity,accepted_quantity:String(l.ordered_quantity-l.received_quantity),
      quality:"sellable",unit_cost:String(l.unit_cost)
    })));
  }
  function updateReceiveLine(index:number,field:keyof ReceiveLine,value:string){
    setReceiveLines(old=>old.map((line,i)=>i===index?{...line,[field]:value}:line));
  }
  async function postReceipt(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!supabase||!receiving||!canReceive)return;
    const lines=receiveLines.filter(l=>Number(l.accepted_quantity)>0).map(l=>({
      purchase_order_item_id:l.purchase_order_item_id,accepted_quantity:Number(l.accepted_quantity),quality:l.quality,unit_cost:Number(l.unit_cost)
    }));
    if(!lines.length||lines.some(l=>!Number.isInteger(l.accepted_quantity)||l.accepted_quantity<1||!Number.isFinite(l.unit_cost)||l.unit_cost<0)){
      setMessage("Enter at least one accepted quantity and a valid non-negative unit cost.");return;
    }
    const over=receiveLines.some(l=>Number(l.accepted_quantity)>l.remaining);
    if(over){setMessage("An accepted quantity cannot exceed the remaining quantity on its purchase order line.");return;}
    setSaving(true);setMessage("");
    const receiptNumber=makeNumber("PCR-GR");
    const {data,error}=await supabase.rpc("create_and_post_goods_receipt",{
      p_purchase_order_id:receiving.id,p_receipt_number:receiptNumber,
      p_supplier_invoice_number:invoiceNumber.trim()||null,p_received_date:receivedDate,p_lines:lines
    });
    if(error){setMessage("Goods receipt was not posted. No stock was added. "+error.message);}
    else{setReceiving(null);await load();setMessage(`Goods receipt ${receiptNumber} posted successfully. ${data?.posted_lines??lines.length} line(s) added to the stock ledger.`);}
    setSaving(false);
  }

  if(!isSupabaseConfigured)return <div className="panel pcr-empty"><h2>Connect the PCR database</h2><p>Purchasing records will be stored centrally in the Supabase Development project.</p></div>;

  return <div className="purchases-page">
    <div className="heading"><div><label>SUPPLIERS & STOCK IN</label><h1>Purchases</h1><p>Track suppliers, purchase orders and accepted goods receipts.</p></div><div className="product-actions"><button className="filter" onClick={()=>void load()}><RefreshCw size={14}/> Refresh</button>{canManage&&<><button className="filter" onClick={()=>setShowSupplier(v=>!v)}><Plus size={14}/> Supplier</button><button className="goldbtn" onClick={()=>setShowOrder(true)} disabled={!suppliers.length||!variants.length}><Plus size={15}/> New purchase order</button></>}</div></div>
    {message&&<div className="product-message" role="status">{message}</div>}
    {canManage&&showSupplier&&<section className="panel purchase-form-panel"><div className="panelhead"><div><h2>Add supplier</h2><p>Supplier details are maintained by Owner / Manager.</p></div><button className="close" onClick={()=>setShowSupplier(false)}><X size={17}/></button></div>
      <form className="purchase-form-grid" onSubmit={saveSupplier}>
        <label>Supplier / business name *<input required maxLength={160} value={supplierName} onChange={e=>setSupplierName(e.target.value)} placeholder="Supplier name"/></label>
        <label>Contact person<input value={contactPerson} onChange={e=>setContactPerson(e.target.value)} maxLength={100}/></label>
        <label>Phone<input value={phone} onChange={e=>setPhone(e.target.value)} maxLength={30}/></label>
        <label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} maxLength={254}/></label>
        <label>GSTIN (optional)<input value={gstin} onChange={e=>setGstin(e.target.value)} maxLength={15}/></label>
        <label>Address<input value={address} onChange={e=>setAddress(e.target.value)} maxLength={500}/></label>
        <label className="purchase-full">Notes<textarea rows={2} value={supplierNotes} onChange={e=>setSupplierNotes(e.target.value)}/></label>
        <div className="purchase-full purchase-buttons"><button type="button" className="filter" onClick={()=>setShowSupplier(false)}>Cancel</button><button className="goldbtn" type="submit" disabled={saving}>{saving?"Saving…":"Save supplier"}</button></div>
      </form>
    </section>}
    <div className="purchase-summary">
      <div className="metric"><div className="metatop"><span>ACTIVE SUPPLIERS</span><i><Truck size={16}/></i></div><strong>{suppliers.length}</strong><small>Supplier records</small></div>
      <div className="metric"><div className="metatop"><span>OPEN PURCHASE ORDERS</span><i><ClipboardCheck size={16}/></i></div><strong>{orders.filter(o=>["ordered","partially_received"].includes(o.status)).length}</strong><small>Awaiting full receipt</small></div>
      <div className="metric"><div className="metatop"><span>GOODS RECEIPTS</span><i><PackageCheck size={16}/></i></div><strong>{receipts.filter(r=>r.status==="posted").length}</strong><small>Posted receipts in recent list</small></div>
    </div>
    <section className="panel catalogue"><div className="panelhead"><div><h2>Purchase orders</h2><p>Stock is not increased when an order is created.</p></div><b className="count">{orders.length}</b></div>
      {loading?<p className="pcr-empty">Loading purchasing records…</p>:orders.length===0?<p className="pcr-empty">No purchase orders yet. Add a supplier and create your first order.</p>:<div className="tablewrap"><table><thead><tr><th>PO NUMBER</th><th>SUPPLIER</th><th>ORDER DATE</th><th>ITEMS</th><th>RECEIVED</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{orders.map(po=>{
        const total=po.purchase_order_items.reduce((n,l)=>n+l.ordered_quantity,0),received=po.purchase_order_items.reduce((n,l)=>n+l.received_quantity,0);
        return <tr key={po.id}><td><b>{po.po_number}</b><small className="muted">{po.expected_date?"Expected "+po.expected_date:"No expected date"}</small></td><td>{po.suppliers?.name??"Supplier"}</td><td>{po.order_date}</td><td>{po.purchase_order_items.length} variants</td><td>{received} / {total}</td><td><span className={"status "+(po.status==="received"?"green":po.status==="partially_received"?"amber":po.status==="cancelled"?"red":"")}>{po.status.replaceAll("_"," ")}</span></td><td>{canReceive&&["ordered","partially_received"].includes(po.status)&&<button className="link" onClick={()=>openReceive(po)}>Receive stock ↗</button>}</td></tr>;
      })}</tbody></table></div>}
    </section>
    <section className="panel catalogue"><div className="panelhead"><div><h2>Goods receipts</h2><p>Only posted receipts affect inventory stock and cost.</p></div><b className="count">{receipts.length}</b></div>
      {receipts.length===0?<p className="pcr-empty">No goods receipts recorded yet.</p>:<div className="tablewrap"><table><thead><tr><th>RECEIPT</th><th>SUPPLIER</th><th>PO NUMBER</th><th>SUPPLIER INVOICE</th><th>DATE</th><th>UNITS</th><th>STATUS</th></tr></thead><tbody>{receipts.map(r=><tr key={r.id}><td><b>{r.receipt_number}</b></td><td>{r.purchase_orders?.suppliers?.name??"Supplier"}</td><td>{r.purchase_orders?.po_number??"—"}</td><td>{r.supplier_invoice_number||"—"}</td><td>{r.received_date}</td><td>{r.goods_receipt_items.reduce((n,l)=>n+l.accepted_quantity,0)}</td><td><span className={"status "+(r.status==="posted"?"green":"amber")}>{r.status}</span></td></tr>)}</tbody></table></div>}
    </section>
    <section className="panel catalogue"><div className="panelhead"><div><h2>Supplier bills & outstanding balances</h2><p>Posted goods receipts create supplier bills automatically. Payments are recorded separately.</p></div><b className="count">{bills.length}</b></div>\n      <div className="purchase-summary supplier-payable-summary"><div className="metric"><div className="metatop"><span>TOTAL BILLS</span><i><Wallet size={16}/></i></div><strong>₹{bills.reduce((n,b)=>n+Number(b.bill_amount),0).toLocaleString("en-IN",{minimumFractionDigits:2})}</strong><small>Posted receipt values</small></div><div className="metric"><div className="metatop"><span>PAID</span><i><PackageCheck size={16}/></i></div><strong>₹{bills.reduce((n,b)=>n+(b.supplier_payments??[]).reduce((m,p)=>m+Number(p.amount),0),0).toLocaleString("en-IN",{minimumFractionDigits:2})}</strong><small>Recorded supplier payments</small></div><div className="metric"><div className="metatop"><span>OUTSTANDING</span><i><Truck size={16}/></i></div><strong>₹{bills.reduce((n,b)=>n+Math.max(0,Number(b.bill_amount)-(b.supplier_payments??[]).reduce((m,p)=>m+Number(p.amount),0)),0).toLocaleString("en-IN",{minimumFractionDigits:2})}</strong><small>Unpaid bill balance</small></div></div>\n      {bills.length===0?<p className="pcr-empty">No supplier bills yet. Bills are created when goods receipts are posted.</p>:<div className="tablewrap"><table><thead><tr><th>SUPPLIER / BILL</th><th>DATE</th><th>BILL VALUE</th><th>PAID</th><th>BALANCE</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{bills.map(b=>{const paid=(b.supplier_payments??[]).reduce((n,p)=>n+Number(p.amount),0),balance=Math.max(0,Number(b.bill_amount)-paid);return <tr key={b.id}><td><b>{b.suppliers?.name??"Supplier"}</b><small className="muted">{b.bill_number}</small></td><td>{b.bill_date}</td><td>₹{Number(b.bill_amount).toLocaleString("en-IN",{minimumFractionDigits:2})}</td><td>₹{paid.toLocaleString("en-IN",{minimumFractionDigits:2})}</td><td><b>₹{balance.toLocaleString("en-IN",{minimumFractionDigits:2})}</b></td><td><span className={"status "+(balance===0?"green":paid>0?"amber":"red")}>{balance===0?"paid":paid>0?"partially paid":"unpaid"}</span></td><td>{canManage&&balance>0&&<button className="link" onClick={()=>{setPayingBill(b);setPaymentAmount(balance.toFixed(2));setPaymentDate(new Date().toISOString().slice(0,10));}}>Record payment ↗</button>}</td></tr>})}</tbody></table></div>}\n    </section>\n    <section className="panel catalogue"><div className="panelhead"><div><h2>Supplier payment history</h2><p>Payment references and methods recorded against supplier bills.</p></div><b className="count">{payments.length}</b></div>\n      {payments.length===0?<p className="pcr-empty">No supplier payments recorded.</p>:<div className="tablewrap"><table><thead><tr><th>PAYMENT REF</th><th>DATE</th><th>BILL</th><th>METHOD</th><th>REFERENCE</th><th>AMOUNT</th></tr></thead><tbody>{payments.map(p=><tr key={p.id}><td><b>{p.payment_number}</b></td><td>{p.payment_date}</td><td>{bills.find(b=>b.id===p.supplier_bill_id)?.bill_number??"—"}</td><td>{p.payment_method.replaceAll("_"," ")}</td><td>{p.reference_number||"—"}</td><td><b>₹{Number(p.amount).toLocaleString("en-IN",{minimumFractionDigits:2})}</b></td></tr>)}</tbody></table></div>}\n    </section>\n    <section className="panel catalogue"><div className="panelhead"><div><h2>Supplier directory</h2><p>Contact and tax details for active suppliers.</p></div><b className="count">{suppliers.length}</b></div>
      {suppliers.length===0?<p className="pcr-empty">No suppliers added yet.</p>:<div className="tablewrap"><table><thead><tr><th>SUPPLIER</th><th>CONTACT</th><th>PHONE</th><th>GSTIN</th></tr></thead><tbody>{suppliers.map(s=><tr key={s.id}><td><b>{s.name}</b></td><td>{s.contact_person||"—"}</td><td>{s.phone||"—"}</td><td>{s.gstin||"—"}</td></tr>)}</tbody></table></div>}
    </section>
    {payingBill&&<div className="overlay" onClick={()=>!saving&&setPayingBill(null)}><div className="modal purchase-modal" onClick={e=>e.stopPropagation()}><div className="panelhead"><div><h2>Record supplier payment</h2><p>{payingBill.suppliers?.name} · {payingBill.bill_number}</p></div><button className="close" onClick={()=>setPayingBill(null)}><X/></button></div><form onSubmit={recordPayment}><label>Payment amount ₹ *<input type="number" min="0.01" max={Math.max(0,Number(payingBill.bill_amount)-(payingBill.supplier_payments??[]).reduce((n,p)=>n+Number(p.amount),0))} step="0.01" required value={paymentAmount} onChange={e=>setPaymentAmount(e.target.value)}/></label><label>Payment date *<input type="date" required value={paymentDate} onChange={e=>setPaymentDate(e.target.value)}/></label><label>Payment method *<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option value="bank_transfer">Bank transfer</option><option value="physical_upi">Physical UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="cheque">Cheque</option></select></label><label>Transaction / cheque reference<input maxLength={120} value={paymentReference} onChange={e=>setPaymentReference(e.target.value)}/></label><label>Notes<textarea rows={2} value={paymentNotes} onChange={e=>setPaymentNotes(e.target.value)}/></label><div className="actions"><button type="button" className="filter" onClick={()=>setPayingBill(null)}>Cancel</button><button type="submit" className="goldbtn" disabled={saving}>{saving?"Recording…":"Record payment"}</button></div></form></div></div>}\n    {showOrder&&<div className="overlay" onClick={()=>!saving&&setShowOrder(false)}><div className="modal purchase-modal" onClick={e=>e.stopPropagation()}><div className="panelhead"><div><h2>New purchase order</h2><p>Ordering does not add stock to the store.</p></div><button className="close" onClick={()=>setShowOrder(false)}><X/></button></div>
      <form onSubmit={saveOrder}>
        <label>Supplier *<select required value={supplierId} onChange={e=>setSupplierId(e.target.value)}><option value="">Choose supplier</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Expected delivery date<input type="date" value={expectedDate} onChange={e=>setExpectedDate(e.target.value)}/></label>
        <label>Order notes<textarea rows={2} value={poNotes} onChange={e=>setPoNotes(e.target.value)}/></label>
        <div className="variant-heading"><b>Order lines</b><button type="button" className="filter" onClick={()=>setDraftLines(old=>[...old,{variant_id:"",quantity:"1",unit_cost:""}])}><Plus size={13}/> Add line</button></div>
        {draftLines.map((line,i)=><div className="variant-row" key={i}><div className="variant-title"><b>Line {i+1}</b>{draftLines.length>1&&<button type="button" onClick={()=>setDraftLines(old=>old.filter((_,j)=>j!==i))}><X size={14}/></button>}</div><div className="purchase-line-grid"><label>Product / SKU *<select required value={line.variant_id} onChange={e=>updateDraftLine(i,"variant_id",e.target.value)}><option value="">Choose variant</option>{variantOptions.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label><label>Quantity *<input type="number" min="1" step="1" required value={line.quantity} onChange={e=>updateDraftLine(i,"quantity",e.target.value)}/></label><label>Unit cost ₹ *<input type="number" min="0" step="0.01" required value={line.unit_cost} onChange={e=>updateDraftLine(i,"unit_cost",e.target.value)}/></label></div></div>)}
        <div className="actions"><button type="button" className="filter" onClick={()=>setShowOrder(false)}>Cancel</button><button type="submit" className="goldbtn" disabled={saving}>{saving?"Saving…":"Create purchase order"}</button></div>
      </form>
    </div></div>}
    {receiving&&<div className="overlay" onClick={()=>!saving&&setReceiving(null)}><div className="modal purchase-modal" onClick={e=>e.stopPropagation()}><div className="panelhead"><div><h2>Receive goods</h2><p>{receiving.po_number} · {receiving.suppliers?.name}</p></div><button className="close" onClick={()=>setReceiving(null)}><X/></button></div>
      <form onSubmit={postReceipt}>
        <label>Supplier invoice / bill number<input value={invoiceNumber} onChange={e=>setInvoiceNumber(e.target.value)} maxLength={100} placeholder="Optional invoice reference"/></label>
        <label>Received date<input type="date" required value={receivedDate} onChange={e=>setReceivedDate(e.target.value)}/></label>
        <div className="receipt-lines">{receiveLines.map((line,i)=><div className="variant-row" key={line.purchase_order_item_id}><div className="variant-title"><b>{line.product_name} · {line.sku}</b><span>{line.remaining} remaining</span></div><div className="purchase-line-grid"><label>Accepted qty<input type="number" min="0" max={line.remaining} step="1" value={line.accepted_quantity} onChange={e=>updateReceiveLine(i,"accepted_quantity",e.target.value)}/></label><label>Quality<select value={line.quality} onChange={e=>updateReceiveLine(i,"quality",e.target.value)}><option value="sellable">Sellable</option><option value="inspection">Inspection</option><option value="damaged">Damaged</option></select></label><label>Actual unit cost ₹<input type="number" min="0" step="0.01" value={line.unit_cost} onChange={e=>updateReceiveLine(i,"unit_cost",e.target.value)}/></label></div></div>)}</div>
        <p className="stock-policy">Posting this receipt adds the accepted quantities to the stock movement ledger. Inspection and damaged goods are tracked separately and are not included in sellable stock or weighted-average sellable cost.</p>
        <div className="actions"><button type="button" className="filter" onClick={()=>setReceiving(null)}>Cancel</button><button type="submit" className="goldbtn" disabled={saving}>{saving?"Posting…":"Post goods receipt"}</button></div>
      </form>
    </div></div>}
  </div>;
}
