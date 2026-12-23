import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, MapPin, Search, ShieldCheck, ShoppingBag, Store } from 'lucide-react';
import { money } from '../data';
import { supabase } from '../lib/supabase';

type CatalogueRow = {
  product_id: string;
  product_name: string;
  brand: string | null;
  category_name: string | null;
  description: string | null;
  image_url: string | null;
  variant_id: string;
  sku: string;
  size: string | null;
  colour: string | null;
  selling_price: number;
  in_stock: boolean;
  image_url: string | null;
};

type StoreProduct = {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  description: string | null;
  imageUrl: string | null;
  variants: { id: string; sku: string; size: string | null; colour: string | null; price: number; inStock: boolean }[];
};

export default function Storefront() {
  const [rows, setRows] = useState<CatalogueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) {
        if (active) { setError('The store catalogue is not connected yet. Please try again later.'); setLoading(false); }
        return;
      }
      const { data, error: loadError } = await supabase.rpc('get_public_storefront_catalogue');
      if (!active) return;
      if (loadError) setError('The product catalogue is temporarily unavailable. Please try again shortly.');
      else setRows((data ?? []) as CatalogueRow[]);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, []);

  const products = useMemo<StoreProduct[]>(() => {
    const grouped = new Map<string, StoreProduct>();
    rows.forEach(row => {
      let product = grouped.get(row.product_id);
      if (!product) {
        product = { id: row.product_id, name: row.product_name, brand: row.brand, category: row.category_name || 'Collection', description: row.description, imageUrl: row.image_url, variants: [] };
        grouped.set(row.product_id, product);
      }
      product.variants.push({ id: row.variant_id, sku: row.sku, size: row.size, colour: row.colour, price: Number(row.selling_price), inStock: Boolean(row.in_stock) });
    });
    return [...grouped.values()];
  }, [rows]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(products.map(p => p.category))).sort()], [products]);
  const visible = useMemo(() => products.filter(p => (category === 'All' || p.category === category) && [p.name, p.brand || '', p.category, ...p.variants.flatMap(v => [v.size || '', v.colour || '', v.sku])].join(' ').toLowerCase().includes(search.toLowerCase())), [products, category, search]);

  return <div className="shop-site">
    <div className="shop-topline">A LITTLE MORE STYLE. A LOT MORE YOU. <span>LOCAL STORE · MUDINEPALLI</span></div>
    <header className="shop-header">
      <a className="shop-brand" href="/" aria-label="PCR Mens Wear home"><img src="/pcr-logo.webp" alt="PCR Mens Wear logo" style={{ width: 58, height: 58, objectFit: "contain", borderRadius: 6 }} /><span>PCR <b>MENS WEAR</b><small>EVERYDAY STYLE, REFINED.</small></span></a>
      <nav className="shop-nav"><a href="#collection">SHOP COLLECTION</a><a href="/shop">OUR STORE</a></nav>
      <a className="shop-admin-link" href="/admin"><Store size={16}/> Staff login</a>
    </header>

    <main>
      <section className="shop-hero">
        <div className="shop-hero-copy">
          <span className="shop-eyebrow">THE PCR EDIT · MENSWEAR</span>
          <h1>Find your fit.<br/><em>Own your style.</em></h1>
          <p>Everyday essentials and standout styles, thoughtfully picked for the way you move.</p>
          <a className="shop-hero-cta" href="#collection">EXPLORE THE COLLECTION <ArrowRight size={16}/></a>
          <div className="shop-hero-note"><ShieldCheck size={16}/> Shop with confidence at PCR Mens Wear</div>
        </div>
        <div className="shop-hero-art" aria-label="PCR Mens Wear collection"><div className="shop-art-frame"><span>THE NEW<br/>STANDARD</span><b>PCR / 01</b></div><div className="shop-art-stamp">STYLE<br/>STARTS<br/>HERE.</div></div>
      </section>

      <section className="shop-benefits">
        <div><ShoppingBag size={19}/><span><b>Curated menswear</b><small>Styles for every day</small></span></div>
        <div><ShieldCheck size={19}/><span><b>Secure shopping</b><small>Protected checkout coming soon</small></span></div>
        <div><MapPin size={19}/><span><b>Based in Mudinepalli</b><small>Local store, personal service</small></span></div>
      </section>

      <section className="shop-collection" id="collection">
        <div className="shop-section-heading"><div><span className="shop-eyebrow">MADE FOR YOUR EVERYDAY</span><h2>Explore the collection</h2><p>Discover what's currently available at PCR Mens Wear.</p></div><span className="shop-product-count">{products.length} {products.length === 1 ? 'STYLE' : 'STYLES'}</span></div>
        <div className="shop-tools"><div className="shop-categories">{categories.map(c=><button key={c} className={category===c?'selected':''} onClick={()=>setCategory(c)}>{c}</button>)}</div><label className="shop-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search styles, size or colour"/></label></div>
        {loading ? <div className="shop-empty">Loading the latest collection…</div> : error ? <div className="shop-empty">{error}</div> : visible.length === 0 ? <div className="shop-empty">{products.length === 0 ? 'Our collection is being prepared. Please check back soon.' : 'No matching styles found. Try another search or category.'}</div> :
          <div className="shop-product-grid">{visible.map((p, index)=><article className="shop-product-card" key={p.id}>
            <div className={'shop-product-art tone-'+(index%4)}>{p.imageUrl?<img src={p.imageUrl} alt={p.name} loading="lazy" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:<><span className="shop-product-monogram">PCR</span><span className="shop-product-category">{p.category}</span><span className="shop-product-art-caption">MENSWEAR<br/>COLLECTION</span></>}</div>
            <div className="shop-product-info"><div><span className="shop-product-brand">{p.brand || 'PCR MENS WEAR'}</span><h3>{p.name}</h3></div><strong>{money(Math.min(...p.variants.map(v=>v.price)))}</strong></div>
            <div className="shop-product-meta"><span>{p.variants.length} available {p.variants.length===1?'option':'options'}</span><span>{p.variants.some(v=>v.inStock) ? 'In stock' : 'Out of stock'}</span></div>
            <div className="shop-variant-list">{p.variants.map(v=><span key={v.id}>{[v.size,v.colour].filter(Boolean).join(' · ') || 'Standard'} </span>)}</div>
          </article>)}</div>}
      </section>

      <section className="shop-about" id="about"><span className="shop-eyebrow">YOUR LOCAL MENSWEAR STORE</span><h2>Good style.<br/><em>Right around the corner.</em></h2><p>Visit PCR Mens Wear in Mudinepalli, Andhra Pradesh, or explore our growing collection online.</p><div><MapPin size={17}/> Mudinepalli, Andhra Pradesh</div></section>
    </main>
    <footer className="shop-footer"><a className="shop-brand" href="/" aria-label="PCR Mens Wear home"><img src="/pcr-logo.webp" alt="PCR Mens Wear logo" style={{ width: 48, height: 48, objectFit: "contain", borderRadius: 6 }} /><span>PCR <b>MENS WEAR</b><small>EVERYDAY STYLE, REFINED.</small></span></a><span>© {new Date().getFullYear()} PCR Mens Wear</span><a href="/admin">Staff access</a></footer>
  </div>;
}
