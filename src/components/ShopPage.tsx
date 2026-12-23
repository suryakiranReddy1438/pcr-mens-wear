import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { money } from '../data';
import { supabase } from '../lib/supabase';

type Row = { product_id:string; product_name:string; brand:string|null; category_name:string|null; description:string|null; image_url:string|null; variant_id:string; sku:string; size:string|null; colour:string|null; selling_price:number; in_stock:boolean };
type Product = { id:string; name:string; brand:string|null; category:string; imageUrl:string|null; variants:{id:string;sku:string;size:string|null;colour:string|null;price:number;inStock:boolean}[] };
type CartLine = { variantId:string; productId:string; name:string; option:string; price:number; quantity:number };
const CART_KEY = 'pcr_customer_cart_v1';

export default function ShopPage() {
  const [rows,setRows]=useState<Row[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [search,setSearch]=useState('');
  const [category,setCategory]=useState('All');
  const [selected,setSelected]=useState<Record<string,string>>({});
  const [cart,setCart]=useState<CartLine[]>([]);
  const [cartOpen,setCartOpen]=useState(false);
  const [checkoutOpen,setCheckoutOpen]=useState(false);
  const [customerName,setCustomerName]=useState('');
  const [customerMobile,setCustomerMobile]=useState('');
  const [deliveryAddress,setDeliveryAddress]=useState('');
  const [landmark,setLandmark]=useState('');
  const [customerNote,setCustomerNote]=useState('');
  const [placingOrder,setPlacingOrder]=useState(false);
  const [checkoutError,setCheckoutError]=useState('');
  const [placedOrder,setPlacedOrder]=useState<{order_number:string;total:number}|null>(null);

  useEffect(()=>{ try { const saved=localStorage.getItem(CART_KEY); if(saved) setCart(JSON.parse(saved)); } catch { /* ignore invalid local cart */ } },[]);
  useEffect(()=>{ try { localStorage.setItem(CART_KEY,JSON.stringify(cart)); } catch { /* storage may be unavailable */ } },[cart]);
  useEffect(()=>{
    let active=true;
    async function load(){
      if(!supabase){if(active){setError('The store catalogue is not connected yet.');setLoading(false);}return;}
      const {data,error:loadError}=await supabase.rpc('get_public_storefront_catalogue');
      if(!active)return;
      if(loadError)setError('The product catalogue is temporarily unavailable. Please try again shortly.');
      else setRows((data??[]) as Row[]);
      setLoading(false);
    }
    void load(); return ()=>{active=false;};
  },[]);

  const products=useMemo<Product[]>(()=>{
    const grouped=new Map<string,Product>();
    rows.forEach(r=>{
      let p=grouped.get(r.product_id);
      if(!p){p={id:r.product_id,name:r.product_name,brand:r.brand,category:r.category_name||'Collection',imageUrl:r.image_url,variants:[]};grouped.set(r.product_id,p);}
      p.variants.push({id:r.variant_id,sku:r.sku,size:r.size,colour:r.colour,price:Number(r.selling_price),inStock:Boolean(r.in_stock)});
    });
    return [...grouped.values()];
  },[rows]);
  const categories=useMemo(()=>['All',...Array.from(new Set(products.map(p=>p.category))).sort()],[products]);
  const visible=useMemo(()=>products.filter(p=>(category==='All'||p.category===category)&&[p.name,p.brand||'',p.category,...p.variants.flatMap(v=>[v.size||'',v.colour||'',v.sku])].join(' ').toLowerCase().includes(search.toLowerCase())),[products,category,search]);
  const itemCount=cart.reduce((n,l)=>n+l.quantity,0);
  const total=cart.reduce((n,l)=>n+l.price*l.quantity,0);
  function add(p:Product){
    const v=p.variants.find(x=>x.id===selected[p.id])||p.variants.find(x=>x.inStock);
    if(!v||!v.inStock)return;
    const option=[v.size,v.colour].filter(Boolean).join(' · ')||'Standard';
    setCart(old=>{const found=old.find(x=>x.variantId===v.id);return found?old.map(x=>x.variantId===v.id?{...x,quantity:x.quantity+1}:x):[...old,{variantId:v.id,productId:p.id,name:p.name,option,price:v.price,quantity:1}];});
    setCartOpen(true);
  }
  function changeQty(id:string,delta:number){setCart(old=>old.map(x=>x.variantId===id?{...x,quantity:x.quantity+delta}:x).filter(x=>x.quantity>0));}
  function remove(id:string){setCart(old=>old.filter(x=>x.variantId!==id));}
  async function placeOrder(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault(); if(!supabase||!cart.length)return; setPlacingOrder(true);setCheckoutError('');
    const {data,error}=await supabase.rpc('place_guest_online_order',{p_customer_name:customerName,p_customer_mobile:customerMobile,p_delivery_address:deliveryAddress,p_delivery_landmark:landmark||null,p_customer_note:customerNote||null,p_lines:cart.map(line=>({variant_id:line.variantId,quantity:line.quantity}))});
    if(error){setCheckoutError(error.message);setPlacingOrder(false);return;}
    setPlacedOrder({order_number:data.order_number,total:Number(data.total)});setCart([]);setCheckoutOpen(false);setPlacingOrder(false);
  }

  return <div className="shop-site">
    <div className="shop-topline">A LITTLE MORE STYLE. A LOT MORE YOU. <span>LOCAL STORE · MUDINEPALLI</span></div>
    <header className="shop-header">
      <a className="shop-brand" href="/" aria-label="PCR Mens Wear home"><img src="/pcr-logo.webp" alt="PCR Mens Wear logo" style={{width:58,height:58,objectFit:'contain',borderRadius:6}}/><span>PCR <b>MENS WEAR</b><small>EVERYDAY STYLE, REFINED.</small></span></a>
      <nav className="shop-nav"><a href="/#collection">COLLECTION</a><a href="/shop" aria-current="page">OUR STORE</a></nav>
      <div className="shop-actions"><a className="shop-admin-link" href="/admin">Staff login</a><button className="shop-cart-button" onClick={()=>setCartOpen(true)}><ShoppingBag size={17}/> Cart <b>{itemCount}</b></button></div>
    </header>
    <main className="shop-page">
      <div className="shop-page-intro"><a href="/" className="shop-back"><ArrowLeft size={15}/> Home</a><span className="shop-eyebrow">PCR MENS WEAR · ONLINE STORE</span><h1>Shop the collection.</h1><p>Choose your style, select your size and colour, and add it to your cart.</p></div>
      <div className="shop-tools"><div className="shop-categories">{categories.map(c=><button key={c} className={category===c?'selected':''} onClick={()=>setCategory(c)}>{c}</button>)}</div><label className="shop-search"><span>⌕</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search styles, size or colour"/></label></div>
      {loading?<div className="shop-empty">Loading the latest collection…</div>:error?<div className="shop-empty">{error}</div>:visible.length===0?<div className="shop-empty">{products.length===0?'Our online collection is being prepared. Please check back soon.':'No matching styles found.'}</div>:
        <div className="shop-product-grid">{visible.map((p,index)=>{
          const available=p.variants.filter(v=>v.inStock);
          const chosen=p.variants.find(v=>v.id===selected[p.id])||available[0]||p.variants[0];
          return <article className="shop-product-card" key={p.id}>
            <div className={'shop-product-art tone-'+(index%4)}>{p.imageUrl?<img src={p.imageUrl} alt={p.name} loading="lazy" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:<><span className="shop-product-monogram">PCR</span><span className="shop-product-category">{p.category}</span><span className="shop-product-art-caption">MENSWEAR<br/>COLLECTION</span></>}</div>
            <div className="shop-product-info"><div><span className="shop-product-brand">{p.brand||'PCR MENS WEAR'}</span><h3>{p.name}</h3></div>{chosen&&<strong>{money(chosen.price)}</strong>}</div>
            <label className="shop-variant-select">Choose size / colour<select value={chosen?.id||''} onChange={e=>setSelected(s=>({...s,[p.id]:e.target.value}))}>{p.variants.map(v=><option key={v.id} value={v.id} disabled={!v.inStock}>{[v.size,v.colour].filter(Boolean).join(' · ')||'Standard'}{v.inStock?'':' — Out of stock'}</option>)}</select></label>
            <button className="shop-add-button" disabled={!available.length} onClick={()=>add(p)}><ShoppingBag size={15}/>{available.length?'ADD TO CART':'OUT OF STOCK'}</button>
          </article>;
        })}</div>}
    </main>
    <footer className="shop-footer"><a className="shop-brand" href="/"><img src="/pcr-logo.webp" alt="PCR Mens Wear logo" style={{width:48,height:48,objectFit:'contain',borderRadius:6}}/><span>PCR <b>MENS WEAR</b><small>EVERYDAY STYLE, REFINED.</small></span></a><span>© {new Date().getFullYear()} PCR Mens Wear</span><a href="/admin">Staff access</a></footer>
    {placedOrder&&<div className="shop-cart-backdrop"><section className="shop-checkout-panel shop-order-success"><span className="shop-eyebrow">ORDER RECEIVED</span><h2>Thank you for shopping with PCR.</h2><p>Your order has been placed successfully. Our team will contact you to confirm delivery.</p><div className="shop-order-number">Order number<strong>{placedOrder.order_number}</strong></div><div className="shop-cart-total"><span>Order total</span><strong>{money(placedOrder.total)}</strong></div><button className="shop-add-button" onClick={()=>{setPlacedOrder(null);setCustomerName('');setCustomerMobile('');setDeliveryAddress('');setLandmark('');setCustomerNote('');}}>CONTINUE SHOPPING</button></section></div>}
    {checkoutOpen&&<div className="shop-cart-backdrop" onClick={()=>!placingOrder&&setCheckoutOpen(false)}><section className="shop-checkout-panel" onClick={e=>e.stopPropagation()}><div className="shop-cart-heading"><div><span className="shop-eyebrow">ORDER DETAILS</span><h2>Delivery & checkout</h2></div><button onClick={()=>setCheckoutOpen(false)} aria-label="Close checkout">×</button></div><div className="shop-checkout-summary">{cart.map(line=><div key={line.variantId}><span>{line.name} · {line.option} × {line.quantity}</span><b>{money(line.price*line.quantity)}</b></div>)}<div className="shop-cart-total"><span>Order total</span><strong>{money(total)}</strong></div></div><form className="shop-checkout-form" onSubmit={placeOrder}><label>Full name<input required minLength={2} maxLength={100} value={customerName} onChange={e=>setCustomerName(e.target.value)} placeholder="Your name"/></label><label>Mobile number<input required inputMode="tel" minLength={10} maxLength={20} value={customerMobile} onChange={e=>setCustomerMobile(e.target.value)} placeholder="10-digit mobile number"/></label><label>Delivery address<textarea required minLength={10} maxLength={600} rows={3} value={deliveryAddress} onChange={e=>setDeliveryAddress(e.target.value)} placeholder="House number, street, area, town and PIN code"/></label><label>Landmark (optional)<input maxLength={160} value={landmark} onChange={e=>setLandmark(e.target.value)} placeholder="Nearby landmark"/></label><label>Order note (optional)<textarea maxLength={500} rows={2} value={customerNote} onChange={e=>setCustomerNote(e.target.value)} placeholder="Any delivery instructions?"/></label>{checkoutError&&<p className="shop-checkout-error">{checkoutError}</p>}<p className="shop-checkout-note">No customer account or OTP is needed. Payment and delivery will be coordinated by our store team.</p><button className="shop-add-button" disabled={placingOrder||!cart.length}>{placingOrder?'PLACING ORDER…':'PLACE ORDER · '+money(total)}</button></form></section></div>}
    {cartOpen&&<div className="shop-cart-backdrop" onClick={()=>setCartOpen(false)}><aside className="shop-cart-panel" onClick={e=>e.stopPropagation()}><div className="shop-cart-heading"><div><span className="shop-eyebrow">YOUR SELECTION</span><h2>Shopping cart ({itemCount})</h2></div><button onClick={()=>setCartOpen(false)} aria-label="Close cart">×</button></div>
      {cart.length===0?<div className="shop-cart-empty">Your cart is empty. Explore the collection and add something you love.</div>:<><div className="shop-cart-lines">{cart.map(line=><div className="shop-cart-line" key={line.variantId}><div className="shop-cart-line-info"><b>{line.name}</b><small>{line.option}</small><strong>{money(line.price)}</strong></div><div className="shop-cart-qty"><button onClick={()=>changeQty(line.variantId,-1)} aria-label="Decrease quantity"><Minus size={13}/></button><span>{line.quantity}</span><button onClick={()=>changeQty(line.variantId,1)} aria-label="Increase quantity"><Plus size={13}/></button><button className="shop-cart-remove" onClick={()=>remove(line.variantId)} aria-label="Remove item"><Trash2 size={14}/></button></div></div>)}</div><div className="shop-cart-total"><span>Subtotal</span><strong>{money(total)}</strong></div><p className="shop-checkout-note">Guest checkout is available. No account or OTP is required. Final prices and stock are checked when you place the order.</p><button className="shop-add-button" onClick={()=>{setCartOpen(false);setCheckoutOpen(true);}}>PROCEED TO CHECKOUT</button></>}
    </aside></div>}
  </div>;
}
