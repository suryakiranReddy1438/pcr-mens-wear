import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Plus, RefreshCw, Search, Shirt, Boxes, Package, AlertTriangle, X } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { money } from "../data";

type Category = { id: string; name: string; is_active: boolean };
type VariantDraft = { sku: string; size: string; colour: string; purchase_cost: string; selling_price: string; supplier_mrp: string; low_stock_threshold: string };
type VariantRecord = { id: string; sku: string; size: string | null; colour: string | null; image_url: string | null; purchase_cost: number; latest_purchase_cost: number; weighted_average_cost: number; selling_price: number; supplier_mrp: number | null; low_stock_threshold: number; is_active: boolean; stock_movements: { quantity_delta: number; quality: string }[] };
type ProductRecord = { id: string; name: string; brand: string | null; material: string | null; fit: string | null; is_active: boolean; is_published: boolean; product_categories: { name: string } | null; product_variants: VariantRecord[] };
const emptyVariant = (): VariantDraft => ({ sku: "", size: "", colour: "", purchase_cost: "", selling_price: "", supplier_mrp: "", low_stock_threshold: "2" });

export default function ProductsManagement({ currentRole }: { currentRole: string }) {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [material, setMaterial] = useState("");
  const [fit, setFit] = useState("");
  const [description, setDescription] = useState("");
  const [publishOnline, setPublishOnline] = useState(false);
  const [variants, setVariants] = useState<VariantDraft[]>([emptyVariant()]);
  const [variantPhotos, setVariantPhotos] = useState<Record<string, File>>({});
  const [photoProduct, setPhotoProduct] = useState<ProductRecord | null>(null);
  const [editingPhotos, setEditingPhotos] = useState<Record<string, File>>({});
  const [clearedPhotoColours, setClearedPhotoColours] = useState<string[]>([]);
  const [message, setMessage] = useState("");

  const canManage = currentRole === "owner" || currentRole === "manager";
  async function load() {
    if (!supabase) { setLoading(false); return; }
    setLoading(true); setMessage("");
    const [productResult, categoryResult] = await Promise.all([
      supabase.from("products").select("id,name,brand,material,fit,is_active,is_published,product_categories(name),product_variants(id,sku,size,colour,image_url,purchase_cost,latest_purchase_cost,weighted_average_cost,selling_price,supplier_mrp,low_stock_threshold,is_active,stock_movements(quantity_delta,quality))").order("created_at", { ascending: false }),
      supabase.from("product_categories").select("id,name,is_active").eq("is_active", true).order("name"),
    ]);
    if (productResult.error) setMessage("Could not load products: " + productResult.error.message);
    else setProducts((productResult.data ?? []) as unknown as ProductRecord[]);
    if (categoryResult.error) setMessage("Could not load categories: " + categoryResult.error.message);
    else setCategories((categoryResult.data ?? []) as Category[]);
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  const visible = useMemo(() => products.filter(p => [p.name,p.brand ?? "",p.product_categories?.name ?? "",...p.product_variants.map(v=>[v.sku,v.size ?? "",v.colour ?? ""].join(" "))].join(" ").toLowerCase().includes(search.toLowerCase())), [products,search]);
  const allVariants = products.flatMap(p => p.product_variants.filter(v=>v.is_active).map(v=>({product:p,variant:v})));
  const totalUnits = allVariants.reduce((sum,{variant})=>sum+variant.stock_movements.filter(m=>m.quality==="sellable").reduce((a,m)=>a+m.quantity_delta,0),0);
  const lowCount = allVariants.filter(({variant})=>variant.stock_movements.filter(m=>m.quality==="sellable").reduce((a,m)=>a+m.quantity_delta,0)<=variant.low_stock_threshold).length;
  const inventoryValue = allVariants.reduce((sum,{variant})=>sum+variant.stock_movements.filter(m=>m.quality==="sellable").reduce((a,m)=>a+m.quantity_delta,0)*Number(variant.weighted_average_cost),0);

  function resetForm() { setName("");setBrand("");setCategoryId("");setMaterial("");setFit("");setDescription("");setPublishOnline(false);setVariants([emptyVariant()]);setVariantPhotos({});setShowForm(false); }
  function updateVariant(index:number, field:keyof VariantDraft, value:string) { setVariants(old=>old.map((v,i)=>i===index?{...v,[field]:value}:v)); }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage) return;
    const clean = variants.map(v=>({...v,sku:v.sku.trim(),purchase_cost:Number(v.purchase_cost),selling_price:Number(v.selling_price),supplier_mrp:v.supplier_mrp===""?null:Number(v.supplier_mrp),low_stock_threshold:Number(v.low_stock_threshold)}));
    if (!name.trim() || clean.length===0 || clean.some(v=>!v.sku || v.selling_price<=0 || v.purchase_cost<0 || v.low_stock_threshold<0 || !Number.isFinite(v.selling_price) || !Number.isFinite(v.purchase_cost))) { setMessage("Enter a product name and valid details for every variant. Each variant needs a unique SKU and selling price greater than zero."); return; }
    if (new Set(clean.map(v=>v.sku.toLowerCase())).size!==clean.length) { setMessage("Each variant must have a different SKU."); return; }
    setSaving(true);setMessage("");
    const {data:product,error:productError}=await supabase.from("products").insert({name:name.trim(),brand:brand.trim()||null,category_id:categoryId||null,material:material.trim()||null,fit:fit.trim()||null,description:description.trim()||null,is_published:publishOnline}).select("id").single();
    if(productError||!product){setMessage("Product could not be saved: "+(productError?.message??"Unknown error"));setSaving(false);return;}
    const photoByColour = new Map<string, string | null>();
    for (const v of clean) {
      const key = (v.colour.trim() || "__default__").toLowerCase();
      if (photoByColour.has(key)) continue;
      const file = variantPhotos[key];
      if (!file) { photoByColour.set(key, null); continue; }
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${product.id}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("product-images").upload(path, file, { cacheControl: "3600", upsert: false, contentType: file.type });
      if (uploadError) {
        await supabase.from("products").delete().eq("id", product.id);
        setMessage("Product photo upload failed: " + uploadError.message + ". Please try again.");
        setSaving(false); return;
      }
      const { data: publicData } = supabase.storage.from("product-images").getPublicUrl(path);
      photoByColour.set(key, publicData.publicUrl);
    }
    const rows=clean.map(v=>({product_id:product.id,sku:v.sku,size:v.size.trim()||null,colour:v.colour.trim()||null,purchase_cost:v.purchase_cost,latest_purchase_cost:v.purchase_cost,weighted_average_cost:0,selling_price:v.selling_price,supplier_mrp:v.supplier_mrp,low_stock_threshold:v.low_stock_threshold,image_url:photoByColour.get((v.colour.trim()||"__default__").toLowerCase())??null}));
    const {error:variantError}=await supabase.from("product_variants").insert(rows);
    if(variantError){await supabase.from("products").delete().eq("id",product.id);setMessage("Variant save failed. The incomplete product was rolled back. Check SKU uniqueness and try again. "+variantError.message);setSaving(false);return;}
    setMessage("Product and variants saved to the PCR database. Stock will be added later through an approved goods receipt.");
    resetForm();await load();setSaving(false);
  }

  async function togglePublication(product: ProductRecord) {
    if (!supabase || !canManage) return;
    const nextPublished = !product.is_published;
    setSaving(true);
    setMessage("");
    const { error } = await supabase.from("products").update({ is_published: nextPublished }).eq("id", product.id);
    if (error) {
      setMessage("Online store status could not be changed: " + error.message);
    } else {
      setProducts(old => old.map(item => item.id === product.id ? { ...item, is_published: nextPublished } : item));
      setMessage(nextPublished
        ? product.name + " is now published on the online store."
        : product.name + " is now hidden from the online store.");
    }
    setSaving(false);
  }

  function photoColourKey(colour: string | null) { return (colour?.trim() || "__default__").toLowerCase(); }

  function openPhotoEditor(product: ProductRecord) {
    setPhotoProduct(product);
    setEditingPhotos({});
    setClearedPhotoColours([]);
  }

  async function saveExistingPhotos(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !canManage || !photoProduct) return;
    setSaving(true); setMessage("");
    const groups = new Map<string, VariantRecord[]>();
    for (const variant of photoProduct.product_variants) {
      const key = photoColourKey(variant.colour);
      groups.set(key, [...(groups.get(key) ?? []), variant]);
    }
    for (const [key, group] of groups) {
      let imageUrl = group[0]?.image_url ?? null;
      const file = editingPhotos[key];
      if (file) {
        const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
        const storagePath = `${photoProduct.id}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("product-images").upload(storagePath, file, { cacheControl: "3600", upsert: false, contentType: file.type });
        if (uploadError) { setMessage("Photo upload failed: " + uploadError.message); setSaving(false); return; }
        imageUrl = supabase.storage.from("product-images").getPublicUrl(storagePath).data.publicUrl;
      } else if (clearedPhotoColours.includes(key)) {
        imageUrl = null;
      }
      if (file || clearedPhotoColours.includes(key)) {
        const ids = group.map(v => v.id);
        const { error: updateError } = await supabase.from("product_variants").update({ image_url: imageUrl }).in("id", ids);
        if (updateError) { setMessage("Photo was uploaded but could not be linked to the variants: " + updateError.message); setSaving(false); return; }
      }
    }
    setMessage("Product photos updated successfully.");
    setPhotoProduct(null); setEditingPhotos({}); setClearedPhotoColours([]);
    await load(); setSaving(false);
  }

  async function addCategory(){
    if(!supabase||!canManage||!categoryName.trim())return;
    setAddingCategory(true);const {data,error}=await supabase.from("product_categories").insert({name:categoryName.trim()}).select("id,name,is_active").single();
    if(error)setMessage("Category could not be saved: "+error.message);
    else{setCategories(old=>[...old,data as Category].sort((a,b)=>a.name.localeCompare(b.name)));setCategoryId(data.id);setCategoryName("");setMessage("Category added.");}
    setAddingCategory(false);
  }

  if(!isSupabaseConfigured)return <div className="panel pcr-empty"><h2>Connect the PCR database</h2><p>Set the Supabase Development project URL and publishable key in the app environment. Product records will then be stored centrally instead of in browser memory.</p></div>;
  return <div className="products-page">
    <div className="heading"><div><label>CATALOGUE & INVENTORY</label><h1>Products</h1><p>Database-connected catalogue with separate size and colour variants.</p></div><div className="product-actions"><button className="filter" onClick={()=>void load()}><RefreshCw size={14}/> Refresh</button>{canManage&&<button className="goldbtn" onClick={()=>setShowForm(true)}><Plus size={16}/> Add product</button>}</div></div>
    {message&&<div className="product-message" role="status">{message}</div>}
    <div className="metrics"><div className="metric"><div className="metatop"><span>PRODUCTS</span><i><Shirt size={17}/></i></div><strong>{products.length}</strong><small>Catalogue entries</small></div><div className="metric"><div className="metatop"><span>SELLABLE UNITS</span><i><Boxes size={17}/></i></div><strong>{totalUnits}</strong><small>Calculated from stock ledger</small></div><div className="metric"><div className="metatop"><span>LOW / REORDER</span><i><AlertTriangle size={17}/></i></div><strong>{lowCount}</strong><small>At or below variant threshold</small></div><div className="metric"><div className="metatop"><span>INVENTORY COST</span><i><Package size={17}/></i></div><strong>{money(inventoryValue)}</strong><small>Weighted-average cost basis</small></div></div>
    <section className="panel catalogue"><div className="panelhead"><div><h2>Product catalogue</h2><p>Search by product, brand, category, SKU, size or colour.</p></div><div className="search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search catalogue"/></div></div>
      {loading?<p className="pcr-empty">Loading products from the database…</p>:visible.length===0?<p className="pcr-empty">{products.length===0?"No products yet. Add the first product and its variants.":"No matching products."}</p>:<div className="tablewrap"><table><thead><tr><th>PRODUCT</th><th>SKU / VARIANT</th><th>LATEST COST</th><th>AVG. COST</th><th>SELLING</th><th>SELLABLE STOCK</th><th>STATUS</th><th>ONLINE STORE</th>{canManage&&<th>ACTION</th>}</tr></thead><tbody>{visible.flatMap(p=>p.product_variants.filter(v=>v.is_active).map((v,variantIndex)=>{const qty=v.stock_movements.filter(m=>m.quality==="sellable").reduce((a,m)=>a+m.quantity_delta,0);return <tr key={v.id}><td><b>{p.name}</b><small className="muted">{p.brand||"No brand"} · {p.product_categories?.name||"Uncategorised"}</small></td><td><b>{v.sku}</b><small className="muted">{[v.size,v.colour].filter(Boolean).join(" / ")||"Standard"}</small></td><td>{money(Number(v.latest_purchase_cost))}</td><td>{money(Number(v.weighted_average_cost))}</td><td><b>{money(Number(v.selling_price))}</b></td><td>{qty}</td><td><span className={qty<=0?"status red":qty<=v.low_stock_threshold?"status amber":"status green"}>{qty<=0?"Out of stock":qty<=v.low_stock_threshold?"Low stock":"In stock"}</span></td><td><span className={p.is_published?"status green":"status amber"}>{p.is_published?"Published":"Hidden"}</span></td>{canManage&&<td>{variantIndex===0?<div className="product-actions"><button type="button" className="filter" disabled={saving} onClick={()=>openPhotoEditor(p)}>Add / Edit photo</button><button type="button" className="filter" disabled={saving} onClick={()=>void togglePublication(p)}>{saving?"Saving…":p.is_published?"Unpublish":"Publish"}</button></div>:null}</td>}</tr>}))}</tbody></table></div>}
    </section>
    {photoProduct&&<div className="overlay" onClick={()=>!saving&&setPhotoProduct(null)}><div className="modal product-modal" onClick={e=>e.stopPropagation()}><div className="panelhead"><div><h2>Add / Edit product photos</h2><p>{photoProduct.name} · one photo is shared by all sizes of the same colour.</p></div><button className="close" type="button" onClick={()=>setPhotoProduct(null)} disabled={saving}><X/></button></div><form onSubmit={saveExistingPhotos}><div className="variant-heading"><b>Photos by colour</b></div>{Array.from(new Map(photoProduct.product_variants.map(v=>[photoColourKey(v.colour),v])).entries()).map(([key,v])=><div className="variant-row" key={key}><div className="variant-title"><b>{v.colour?.trim()||"Default / no colour"}</b><small className="muted">{photoProduct.product_variants.filter(x=>photoColourKey(x.colour)===key).map(x=>x.size||"Standard").join(", ")}</small></div>{v.image_url&&!editingPhotos[key]&&!clearedPhotoColours.includes(key)&&<img src={v.image_url} alt={photoProduct.name+" "+(v.colour||"")} style={{width:112,height:112,objectFit:"cover",borderRadius:10}}/>}<label>Choose photo (JPG, PNG or WebP, max 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>5*1024*1024||!["image/jpeg","image/png","image/webp"].includes(file.type)){setMessage("Choose a JPG, PNG or WebP image up to 5 MB.");e.currentTarget.value="";return;}setEditingPhotos(old=>({...old,[key]:file}));setClearedPhotoColours(old=>old.filter(x=>x!==key));}}/></label>{editingPhotos[key]&&<small className="muted">Selected: {editingPhotos[key].name}</small>}{(v.image_url||editingPhotos[key])&&<label><input type="checkbox" checked={clearedPhotoColours.includes(key)} onChange={e=>{setClearedPhotoColours(old=>e.target.checked?[...old,key]:old.filter(x=>x!==key));if(e.target.checked)setEditingPhotos(old=>{const next={...old};delete next[key];return next;});}}/> Remove photo for this colour</label>}</div>)}<p className="stock-policy">Changing a photo only updates the product catalogue and online store display. It does not change stock or purchase records.</p><div className="actions"><button type="button" className="filter" onClick={()=>setPhotoProduct(null)} disabled={saving}>Cancel</button><button type="submit" className="goldbtn" disabled={saving}>{saving?"Saving…":"Save photos"}</button></div></form></div></div>}
    {showForm&&<div className="overlay" onClick={()=>!saving&&resetForm()}><div className="modal product-modal" onClick={e=>e.stopPropagation()}><div className="panelhead"><div><h2>Add product</h2><p>One product can have multiple size / colour SKUs.</p></div><button className="close" type="button" onClick={resetForm} disabled={saving}><X/></button></div>
      <form onSubmit={saveProduct}>
        <div className="product-form-grid"><label>Product name *<input required maxLength={160} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Premium Cotton Shirt"/></label><label>Brand<input maxLength={100} value={brand} onChange={e=>setBrand(e.target.value)} placeholder="Brand name"/></label><div className="category-field"><label>Category<select value={categoryId} onChange={e=>setCategoryId(e.target.value)}><option value="">Choose category</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div className="quick-category"><input aria-label="New category name" value={categoryName} onChange={e=>setCategoryName(e.target.value)} placeholder="Add category name"/><button type="button" onClick={()=>void addCategory()} disabled={addingCategory||!categoryName.trim()}>{addingCategory?"…":"Add"}</button></div></div><label>Material<input maxLength={100} value={material} onChange={e=>setMaterial(e.target.value)} placeholder="Cotton, denim, etc."/></label><label>Fit<input maxLength={100} value={fit} onChange={e=>setFit(e.target.value)} placeholder="Regular, slim, relaxed…"/></label></div>
        <label className="publish-toggle"><input type="checkbox" checked={publishOnline} onChange={e=>setPublishOnline(e.target.checked)}/> Publish this product on the public online store <small>Leave unchecked to keep it private until you are ready.</small></label><label className="product-description">Description<textarea rows={2} maxLength={2000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Optional product details"/></label>
        <div className="variant-heading"><b>Variants & pricing</b><button type="button" className="filter" onClick={()=>setVariants(old=>[...old,emptyVariant()])}><Plus size={13}/> Add variant</button></div>
        {variants.map((v,i)=><div className="variant-row" key={i}><div className="variant-title"><b>Variant {i+1}</b>{variants.length>1&&<button type="button" onClick={()=>setVariants(old=>old.filter((_,j)=>j!==i))} aria-label="Remove variant"><X size={14}/></button>}</div><div className="variant-fields"><label>SKU *<input required value={v.sku} onChange={e=>updateVariant(i,"sku",e.target.value)} placeholder="PCR-SH-001-M"/></label><label>Size<input value={v.size} onChange={e=>updateVariant(i,"size",e.target.value)} placeholder="M / 32 / XL"/></label><label>Colour<input value={v.colour} onChange={e=>updateVariant(i,"colour",e.target.value)} placeholder="Black"/></label><label>Latest purchase cost ₹ *<input required type="number" min="0" step="0.01" value={v.purchase_cost} onChange={e=>updateVariant(i,"purchase_cost",e.target.value)}/></label><label>Selling price ₹ *<input required type="number" min="0.01" step="0.01" value={v.selling_price} onChange={e=>updateVariant(i,"selling_price",e.target.value)}/></label><label>Supplier MRP ₹<input type="number" min="0" step="0.01" value={v.supplier_mrp} onChange={e=>updateVariant(i,"supplier_mrp",e.target.value)}/></label><label>Low stock alert<input required type="number" min="0" step="1" value={v.low_stock_threshold} onChange={e=>updateVariant(i,"low_stock_threshold",e.target.value)}/></label></div></div>)}
        <p className="stock-policy">No stock is added when a product is created. Physical stock enters the system only through an approved goods receipt or opening-stock process, preserving the stock movement history.</p>
        <div className="actions"><button type="button" className="filter" onClick={resetForm} disabled={saving}>Cancel</button><button type="submit" className="goldbtn" disabled={saving}>{saving?"Saving…":"Save product & variants"}</button></div>
      </form>
    </div></div>}
  </div>;
}
