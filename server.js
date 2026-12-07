// Ultimate Mart server - koi npm package nahi chahiye. Chalane ke liye: node server.js
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const ADMIN = process.env.ADMIN_PASS || 'admin123';      // BADAL DO!
const DELIV = process.env.DELIVERY_PASS || 'boy123';     // BADAL DO!
const PHONE = process.env.ORDER_PHONE || '9129920339';
const FILE = path.join(__dirname, 'data.json');
let db = { shops: [], orders: [], oseq: 1000, sseq: 1 };
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {}
const save = () => fs.writeFileSync(FILE, JSON.stringify(db));
const out = (res, c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
const clip = (s, n) => String(s || '').trim().slice(0, n);

function newOrder(b, source) {
  const o = { id: ++db.oseq, name: clip(b.name, 60), phone: clip(b.phone, 15).replace(/\D/g, ''),
    address: clip(b.address, 200), items: clip(b.items, 600), source, status: 'pending', shopId: null, t0: Date.now() };
  if (!o.name || o.phone.length < 10 || !o.address || !o.items) return null;
  db.orders.push(o); save(); return o;
}
const shopName = id => (db.shops.find(s => s.id === id) || {}).name || '';

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname, h = req.headers;
  if (req.method === 'GET' && !p.startsWith('/api')) {
    return fs.readFile(path.join(__dirname, 'index.html'), (e, d) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(d); });
  }
  let raw = '';
  req.on('data', c => { raw += c; if (raw.length > 20000) req.destroy(); });
  req.on('end', () => {
    let b = {}; try { b = raw ? JSON.parse(raw) : {}; } catch (e) {}
    const isAdmin = h['x-key'] === ADMIN, isDel = h['x-key'] === DELIV;
    const shop = db.shops.find(s => String(s.id) === h['x-shop'] && s.pin === h['x-key']);
    const find = id => db.orders.find(o => o.id === +id);

    if (p === '/api/info') return out(res, 200, { phone: PHONE });

    // ---- Customer ----
    if (p === '/api/order' && req.method === 'POST') {
      const o = newOrder(b, 'web');
      return o ? out(res, 200, { id: o.id }) : out(res, 400, { error: 'Naam, 10 ank ka phone, pata aur saamaan bharo' });
    }
    if (p === '/api/track') {
      const o = find(u.searchParams.get('id'));
      if (!o || o.phone !== (u.searchParams.get('phone') || '')) return out(res, 404, { error: 'Order nahi mila' });
      return out(res, 200, { status: o.status, shop: o.shopId ? shopName(o.shopId) : '' });
    }

    // ---- Dukaandar ----
    if (p.startsWith('/api/shop/')) {
      if (!shop) return out(res, 401, { error: 'Galat ID ya PIN' });
      if (p === '/api/shop/orders') {
        const pending = shop.open ? db.orders.filter(o => o.status === 'pending').map(o => ({ id: o.id, items: o.items, address: o.address, status: o.status, t0: o.t0 })) : [];
        const mine = db.orders.filter(o => o.shopId === shop.id).slice(-20).reverse();
        return out(res, 200, { name: shop.name, open: shop.open, pending, mine });
      }
      if (p === '/api/shop/toggle') { shop.open = !shop.open; save(); return out(res, 200, { open: shop.open }); }
      if (p === '/api/shop/accept') {
        const o = find(b.id);
        if (!shop.open) return out(res, 403, { error: 'Pehle Online ho jao' });
        if (!o || o.status !== 'pending') return out(res, 409, { error: 'Ye order kisi aur dukaan ko mil gaya' });
        o.status = 'accepted'; o.shopId = shop.id; o.tAcc = Date.now(); save();
        return out(res, 200, { ok: true });
      }
    }

    // ---- Delivery boy ----
    if (p.startsWith('/api/delivery')) {
      if (!isDel) return out(res, 401, { error: 'Galat password' });
      if (p === '/api/delivery') {
        const list = db.orders.filter(o => o.status === 'accepted' || o.status === 'picked').map(o => {
          const s = db.shops.find(x => x.id === o.shopId) || {};
          return Object.assign({}, o, { shop: s.name, shopAddress: s.address, shopPhone: s.phone });
        });
        return out(res, 200, { list });
      }
      if (p === '/api/delivery/status') {
        const o = find(b.id);
        if (o && o.status === 'accepted' && b.status === 'picked') o.status = 'picked';
        else if (o && o.status === 'picked' && b.status === 'delivered') { o.status = 'delivered'; o.tDone = Date.now(); }
        else return out(res, 400, { error: 'Galat status' });
        save(); return out(res, 200, { ok: true });
      }
    }

    // ---- Admin (aap) ----
    if (p.startsWith('/api/admin')) {
      if (!isAdmin) return out(res, 401, { error: 'Galat password' });
      if (p === '/api/admin') return out(res, 200, { shops: db.shops, orders: db.orders.slice(-100).reverse().map(o => Object.assign({}, o, { shop: shopName(o.shopId) })) });
      if (p === '/api/admin/shop') {
        const s = { id: db.sseq++, name: clip(b.name, 60), phone: clip(b.phone, 15), address: clip(b.address, 200), pin: clip(b.pin, 20), open: true };
        if (!s.name || !s.pin) return out(res, 400, { error: 'Dukaan ka naam aur PIN zaroori hai' });
        db.shops.push(s); save(); return out(res, 200, s);
      }
      if (p === '/api/admin/shop/delete') { db.shops = db.shops.filter(s => s.id !== +b.id); save(); return out(res, 200, { ok: true }); }
      if (p === '/api/admin/order') {
        const o = newOrder(b, 'call');
        return o ? out(res, 200, { id: o.id }) : out(res, 400, { error: 'Naam, 10 ank ka phone, pata aur saamaan bharo' });
      }
      if (p === '/api/admin/cancel') { const o = find(b.id); if (o && o.status !== 'delivered') { o.status = 'cancelled'; save(); } return out(res, 200, { ok: true }); }
    }
    out(res, 404, { error: 'Not found' });
  });
}).listen(PORT, () => console.log('Ultimate Mart chalu: http://localhost:' + PORT));
