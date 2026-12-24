import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, UserRound, ShoppingBag, RotateCcw, CalendarDays, Phone, ArrowUpRight } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { money } from "../data";

type SaleItem = { id:string; product_name_snapshot:string; sku_snapshot:string; size_snapshot:string|null; colour_snapshot:string|null; quantity:number; unit_price:number; line_total:number };
type Sale = { id:string; invoice_number:string; customer_name:string|null; customer_mobile:string|null; total_amount:number; status:string; channel:string; sold_at:string; sale_items:SaleItem[] };
type OnlineItem = { id:string; product_name_snapshot:string; sku_snapshot:string; size_snapshot:string|null; colour_snapshot:string|null; quantity:number; unit_price:number; line_total:number };
type OnlineOrder = { id:string; order_number:string; customer_name:string; customer_mobile:string; delivery_address:string; status:string; total_amount:number; created_at:string; pos_sale_id:string|null; online_order_items:OnlineItem[] };
type CustomerReturn = { id:string; return_number:string; original_sale_id:string; replacement_sale_id:string|null; return_type:string; refund_amount:number; exchange_credit_amount:number; status:string; processed_at:string };
type Customer = { key:string; mobile:string; name:string; sales:Sale[]; orders:OnlineOrder[]; returns:CustomerReturn[]; lastActivity:string; gross:number; refunds:number; onlineOpen:number };

const digits=(value:string|null|undefined)=>(value??"").replace(/\\D/g,"");
const customerKey=(value:string|null|undefined)=>{const d=digits(value);return d.length>=10?d.slice(-10):"";};
const dateLabel=(value:string)=>new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});

export default function CustomersManagement(){
 const [sales,setSales]=useState<Sale[]>([]);
 const [orders,setOrders]=useState<OnlineOrder[]>([]);
 const [returns,setReturns]=useState<CustomerReturn[]>([]);
 const [search,setSearch]=useState("");
 const [selected,setSelected]=useState("");
 const [loading,setLoading]=useState(true);
 const [message,setMessage]=useState("");

 async function load(){
  if(!supabase){setLoading(false);return;}
  setLoading(true);setMessage("");
  const [s,o,r]=await Promise.all([
   supabase.from("sales").select("id,invoice_number,customer_name,customer_mobile,total_amount,status,channel,sold_at,sale_items(id,product_name_snapshot,sku_snapshot,size_snapshot,colour_snapshot,quantity,unit_price,line_total)").order("sold_at",{ascending:false}).limit(500),
   supabase.from("online_orders").select("id,order_number,customer_name,customer_mobile,delivery_address,status,total_amount,created_at,pos_sale_id,online_order_items(id,product_name_snapshot,sku_snapshot,size_snapshot,colour_snapshot,quantity,unit_price,line_total)").order("created_at",{ascending:false}).limit(500),
   supabase.from("customer_returns").select("id,return_number,original_sale_id,replacement_sale_id,return_type,refund_amount,exchange_credit_amount,status,processed_at").order("processed_at",{ascending:false}).limit(500)
  ]);
  const errors=[s.error,o.error,r.error].filter(Boolean);
  if(errors.length){setMessage("Some customer history could not be loaded: "+errors.map(e=>e!.message).join(" · "));}
  setSales((s.data??[]) as unknown as Sale[]);
  setOrders((o.data??[]) as unknown as OnlineOrder[]);
  setReturns((r.data??[]) as unknown as CustomerReturn[]);
  setLoading(false);
 }
 useEffect(()=>{void load();},[]);

 const customers=useMemo(()=>{
  const map=new Map<string,Customer>();
  const ensure=(mobile:string|null|undefined,name:string|null|undefined)=>{
   const key=customerKey(mobile);if(!key)return null;
   let c=map.get(key);
   if(!c){c={key,mobile:mobile??key,name:(name??"").trim()||"Customer",sales:[],orders:[],returns:[],lastActivity:"",gross:0,refunds:0,onlineOpen:0};map.set(key,c);}
   else if(c.name==="Customer"&&name?.trim())c.name=name.trim();
   return c;
  };
  for(const s of sales){const c=ensure(s.customer_mobile,s.customer_name);if(c)c.sales.push(s);}
  for(const o of orders){const c=ensure(o.customer_mobile,o.customer_name);if(c)c.orders.push(o);}
  const saleById=new Map(sales.map(s=>[s.id,s]));
  for(const r of returns){const sale=saleById.get(r.original_sale_id);const c=ensure(sale?.customer_mobile,sale?.customer_name);if(c)c.returns.push(r);}
  for(const c of map.values()){
   c.sales=c.sales.filter(s=>s.status!=="cancelled");
   c.gross=c.sales.reduce((n,s)=>n+Number(s.total_amount||0),0);
   c.refunds=c.returns.filter(r=>r.return_type==="refund").reduce((n,r)=>n+Number(r.refund_amount||0),0);
   c.onlineOpen=c.orders.filter(o=>!o.pos_sale_id&&!["cancelled","delivered"].includes(o.status)).reduce((n,o)=>n+Number(o.total_amount||0),0);
   const dates=[...c.sales.map(s=>s.sold_at),...c.orders.map(o=>o.created_at),...c.returns.map(r=>r.processed_at)].filter(Boolean).sort();
   c.lastActivity=dates.at(-1)??"";
  }
  return [...map.values()].sort((a,b)=>b.lastActivity.localeCompare(a.lastActivity));
 },[sales,orders,returns]);

 const filtered=useMemo(()=>customers.filter(c=>(c.name+" "+c.mobile+" "+c.key).toLowerCase().includes(search.toLowerCase())),[customers,search]);
 const active=customers.find(c=>c.key===selected)??filtered[0]??null;
 const totalPurchases=customers.reduce((n,c)=>n+c.gross,0);
 const totalRefunds=customers.reduce((n,c)=>n+c.refunds,0);
 const onlineOutstanding=customers.reduce((n,c)=>n+c.onlineOpen,0);
 const allEvents=active?[
  ...active.sales.map(s=>({id:s.id,date:s.sold_at,type:"sale" as const,title:s.invoice_number,detail:s.sale_items?.map(i=>i.product_name_snapshot+" × "+i.quantity).join(", ")||"POS invoice",amount:Number(s.total_amount),status:s.status,channel:s.channel})),
  ...active.orders.map(o=>({id:o.id,date:o.created_at,type:"order" as const,title:o.order_number,detail:o.online_order_items?.map(i=>i.product_name_snapshot+" × "+i.quantity).join(", ")||"Online order",amount:Number(o.total_amount),status:o.status,channel:o.pos_sale_id?"Online · converted to POS":"Online"})),
  ...active.returns.map(r=>({id:r.id,date:r.processed_at,type:"return" as const,title:r.return_number,detail:r.return_type==="refund"?"Refund against original invoice":"Exchange credit against original invoice",amount:Number(r.refund_amount||r.exchange_credit_amount),status:r.status,channel:r.return_type}))
 ].sort((a,b)=>b.date.localeCompare(a.date)):[];
 const totalUnits=active?.sales.reduce((n,s)=>n+(s.sale_items??[]).reduce((m,i)=>m+i.quantity,0),0)??0;

 if(!isSupabaseConfigured)return <div className="panel pcr-empty">Connect the PCR database to view customer records.</div>;
 return <div className="customers-page">
  <div className="heading"><div><label>RELATIONSHIP MANAGEMENT</label><h1>Customers</h1><p>One customer view across store invoices, online orders and after-sales history.</p></div><button className="filter" onClick={()=>void load()}><RefreshCw size={14}/> Refresh</button></div>
  {message&&<div className="product-message" role="status">{message}</div>}
  <div className="purchase-summary customer-summary">
   <div className="metric"><div className="metatop"><span>IDENTIFIED CUSTOMERS</span><i><UserRound size={16}/></i></div><strong>{customers.length}</strong><small>Matched using mobile number</small></div>
   <div className="metric"><div className="metatop"><span>GROSS INVOICED SALES</span><i><ShoppingBag size={16}/></i></div><strong>{money(totalPurchases)}</strong><small>Non-cancelled POS invoices</small></div>
   <div className="metric"><div className="metatop"><span>REFUNDS RECORDED</span><i><RotateCcw size={16}/></i></div><strong>{money(totalRefunds)}</strong><small>Completed customer refunds</small></div>
   <div className="metric"><div className="metatop"><span>OPEN ONLINE ORDERS</span><i><ShoppingBag size={16}/></i></div><strong>{money(onlineOutstanding)}</strong><small>Not yet delivered, cancelled or invoiced</small></div>
  </div>
  <div className="customer-workspace">
   <section className="panel customer-directory">
    <div className="panelhead"><div><h2>Customer directory</h2><p>{customers.length} identified customers</p></div></div>
    <div className="customer-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name or mobile number"/></div>
    {loading?<p className="pcr-empty">Loading customer history…</p>:filtered.length===0?<p className="pcr-empty">No customers with a mobile number found. Customers are identified from recorded invoices and online orders.</p>:<div className="customer-list">{filtered.map(c=><button key={c.key} className={"customer-list-item "+((active?.key===c.key)?"selected":"")} onClick={()=>setSelected(c.key)}><span className="customer-avatar">{c.name.slice(0,1).toUpperCase()}</span><span className="customer-list-main"><b>{c.name}</b><small><Phone size={12}/>{c.mobile}</small></span><span className="customer-list-meta"><b>{money(c.gross-c.refunds)}</b><small>{c.sales.length} invoice{c.sales.length===1?"":"s"}</small></span></button>)}</div>}
   </section>
   <section className="panel customer-detail">
    {!active?<div className="customer-empty"><UserRound size={30}/><h2>Select a customer</h2><p>Customer profile and complete transaction history will appear here.</p></div>:<>
     <div className="customer-profile-head"><div className="customer-profile-avatar">{active.name.slice(0,1).toUpperCase()}</div><div><label>CUSTOMER PROFILE</label><h2>{active.name}</h2><p><Phone size={14}/>{active.mobile}</p></div></div>
     <div className="customer-stats"><div><small>NET PURCHASE VALUE</small><b>{money(active.gross-active.refunds)}</b></div><div><small>POS INVOICES</small><b>{active.sales.length}</b></div><div><small>UNITS PURCHASED</small><b>{totalUnits}</b></div><div><small>LAST ACTIVITY</small><b>{active.lastActivity?new Date(active.lastActivity).toLocaleDateString("en-IN"):"—"}</b></div></div>
     <div className="customer-section-title"><div><h3>Purchase & activity history</h3><p>Invoices, online orders, returns and exchanges</p></div><span>{allEvents.length} records</span></div>
     {allEvents.length===0?<p className="pcr-empty">No transaction history for this customer.</p>:<div className="customer-timeline">{allEvents.map(event=><article className="customer-event" key={event.type+"-"+event.id}><span className={"customer-event-icon "+event.type}>{event.type==="sale"?<ShoppingBag size={15}/>:event.type==="order"?<CalendarDays size={15}/>:<RotateCcw size={15}/>}</span><div className="customer-event-main"><div className="customer-event-title"><b>{event.title}</b><span className={"status "+(event.status==="cancelled"?"amber":"green")}>{event.status.replaceAll("_"," ")}</span></div><p>{event.detail}</p><small>{dateLabel(event.date)} · {event.channel}</small></div><strong>{money(event.amount)}</strong></article>)}</div>}
     {active.orders.some(o=>o.delivery_address)&&<div className="customer-address"><b>Most recent delivery address</b><p>{active.orders.find(o=>o.delivery_address)?.delivery_address}</p></div>}
     <div className="customer-note">Customer identity is matched by the last 10 digits of the mobile number. Walk-in invoices without a mobile number are not merged into a named customer. Online orders converted to POS are shown as linked order activity and the POS invoice is counted once in invoiced sales.</div>
    </>}
   </section>
  </div>
 </div>;
}
