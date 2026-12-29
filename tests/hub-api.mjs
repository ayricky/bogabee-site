// End-to-end check of the hub API and the public pages it feeds, against `wrangler pages dev`
// with a local D1 and R2 and a stand-in for Cloudflare Access's signing keys.
//   node tests/hub-api.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startSite, OWNER, root } from './harness.mjs';

const site = await startSite();
const { B, token } = site;
const get = (path, opts = {}) => fetch(B + path, { redirect: 'manual', ...opts });
const as = async (email, aud) => ({ 'cf-access-jwt-assertion': await token(email, aud) });
const api = async (method, path, body, { headers = {}, origin = B } = {}) => fetch(B + path, {
    method, redirect: 'manual',
    headers: { ...(await as()), ...(origin ? { origin } : {}), ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
});
const text = r => r.text();
let n = 0;
const check = async (name, fn) => { await fn(); n++; console.log('ok', name); };

try {
    await check('public pages come from the build before the hub is used', async () => {
        const r = await get('/journal/'); assert.equal(r.status, 200);
        assert.match(await text(r), /No posts yet/);
    });
    await check('the hub turns away anyone not signed in as an owner', async () => {
        assert.equal((await get('/api/hub/content')).status, 401);
        assert.equal((await get('/api/hub/content', { headers: await as('someone@example.com') })).status, 401);
        assert.equal((await get('/api/hub/content', { headers: await as(OWNER, 'other-aud') })).status, 401);
        assert.equal((await get('/api/hub/content', { headers: { 'cf-access-jwt-assertion': 'garbage' } })).status, 401);
        assert.equal((await get('/hub/')).status, 401);
    });
    let seeded;
    await check('first use copies the Apiary page into the hub; the Journal starts empty', async () => {
        const r = await get('/api/hub/content', { headers: await as() }); assert.equal(r.status, 200);
        assert.equal(r.headers.get('cache-control'), 'no-store');
        seeded = await r.json();
        assert.equal(seeded.posts.length, 0);
        assert.equal(seeded.pages.apiary.title, 'Where the honey comes from.');
    });
    await check('changes from another site are refused', async () => {
        assert.equal((await api('PUT', '/api/hub/posts', { title: 'x' }, { origin: 'https://evil.example' })).status, 403);
        assert.equal((await api('PUT', '/api/hub/posts', { title: 'x' }, { origin: null })).status, 403);
    });
    let post;
    await check('a draft saves cleaned and stays off the site', async () => {
        const r = await api('PUT', '/api/hub/posts', { title: 'Spring <b>splits</b>', excerpt: 'New colonies.', body: '<p onclick="x()">Hi<script>alert(1)</script></p><img src="javascript:x">', cover: 'javascript:x' });
        assert.equal(r.status, 200);
        ({ post } = await r.json());
        assert.deepEqual([post.title, post.slug, post.status, post.date, post.body, post.cover], ['Spring splits', 'spring-splits', 'draft', null, '<p>Hi</p>', '']);
        assert.equal((await get('/journal/spring-splits/')).status, 404);
        assert.doesNotMatch(await text(await get('/journal/')), /Spring splits/);
        const pv = await get(`/hub/preview/${post.id}`, { headers: await as() });
        assert.equal(pv.status, 200);
        const pvHtml = await text(pv);
        assert.match(pvHtml, /Draft preview, not published/);
        assert.doesNotMatch(pvHtml, /googletagmanager/);
        assert.equal((await get(`/hub/preview/${post.id}`)).status, 401);
    });
    await check('publishing puts it on the Journal, the homepage and its own page', async () => {
        const r = await api('PUT', '/api/hub/posts', { ...post, status: 'published' }); ({ post } = await r.json());
        assert.match(post.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal((await get('/journal/spring-splits/')).status, 200);
        assert.match(await text(await get('/journal/')), /Spring splits/);
        assert.match(await text(await get('/')), /Spring splits/);
        assert.match(await text(await get('/sitemap.xml')), /<loc>https:\/\/bogabeeapiaries\.com\/journal\/spring-splits\/<\/loc>/);
    });
    await check('a renamed post keeps its old address working', async () => {
        const r = await api('PUT', '/api/hub/posts', { ...post, slug: 'Splitting hives!' }); ({ post } = await r.json());
        assert.equal(post.slug, 'splitting-hives');
        const old = await get('/journal/spring-splits/');
        assert.equal(old.status, 301);
        assert.equal(new URL(old.headers.get('location')).pathname, '/journal/splitting-hives/');
        assert.equal(old.headers.get('cache-control'), 'no-store');
        assert.doesNotMatch(await text(await get('/sitemap.xml')), /spring-splits/);
    });
    await check('every page opts out of automatic dark mode', async () => {
        const dist = join(root, 'dist');
        const lightOnly = (html, name) => {
            const head = html.slice(0, html.indexOf('</head>'));
            assert.match(head, /<meta name="color-scheme" content="only light">/, `${name} has no color-scheme tag`);
            assert.match(head, /<link rel="stylesheet" href="\/assets\/css\/brand\.css">/, `${name} does not load brand.css`);
        };
        assert.match(readFileSync(join(dist, 'assets/css/brand.css'), 'utf8'), /:root\s*\{[^}]*color-scheme: only light;/);

        const built = readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.html'));
        for (const f of ['index.html', '404.html', join('favors', 'index.html'), join('hub', 'index.html')]) assert.ok(built.includes(f), `${f} was not built`);
        for (const f of built) lightOnly(readFileSync(join(dist, f), 'utf8'), f);

        // Pages the Functions write on request.
        const served = async (name, r, status = 200) => { assert.equal(r.status, status, name); lightOnly(await text(r), name); };
        for (const path of ['/', '/apiary/', '/journal/', `/journal/${post.slug}/`]) await served(path, await get(path));
        await served('missing post', await get('/journal/no-such-post/'), 404);
        await served('post preview', await get(`/hub/preview/${post.id}`, { headers: await as() }));
        await served('missing preview', await get('/hub/preview/no-such-post', { headers: await as() }), 404);
        await served('Apiary preview', await api('POST', '/api/hub/preview/apiary', seeded.pages.apiary));
    });
    await check('slugs stay unique', async () => {
        await api('PUT', '/api/hub/posts', { title: 'Honey notes', status: 'draft' });
        const r = await api('PUT', '/api/hub/posts', { title: 'Honey notes', status: 'draft' });
        assert.equal((await r.json()).post.slug, 'honey-notes-2');
    });
    await check('a renamed post\'s old address is not given to another post', async () => {
        const save = async p => (await (await api('PUT', '/api/hub/posts', p)).json()).post;
        const first = await save({ title: 'Harvest time', status: 'published' });
        await save({ ...first, slug: 'harvest-2026' });
        const second = await save({ title: 'Harvest time', status: 'draft' });
        assert.equal(second.slug, 'harvest-time-2');
        assert.equal((await get('/journal/harvest-time/')).status, 301);
        assert.equal((await save({ ...second, excerpt: 'Edited.' })).slug, 'harvest-time-2');
    });
    await check('a post needs a title', async () => {
        const r = await api('PUT', '/api/hub/posts', { title: '  ' });
        assert.equal(r.status, 400); assert.match((await r.json()).error, /title/);
    });
    await check('deleting takes it off the site', async () => {
        assert.equal((await api('DELETE', `/api/hub/posts/${post.id}`)).status, 204);
        assert.equal((await get('/journal/splitting-hives/')).status, 404);
        assert.equal((await api('DELETE', `/api/hub/posts/${post.id}`)).status, 404);
    });
    await check('the Apiary page saves cleaned and shows on the site', async () => {
        const page = { ...seeded.pages.apiary, title: 'Our hives <i>today</i>.', keeper: '<p>Hi <a href="javascript:x">there</a></p>' };
        const r = await api('PUT', '/api/hub/pages/apiary', page); assert.equal(r.status, 200);
        const saved = (await r.json()).page;
        assert.equal(saved.title, 'Our hives today.'); assert.equal(saved.keeper, '<p>Hi there</p>');
        assert.match(await text(await get('/apiary/')), /Our hives today\./);
        assert.equal((await api('PUT', '/api/hub/pages/nope', page)).status, 400);
    });
    await check('a save from an older copy is refused, unless it is the same save again', async () => {
        const put = (path, body) => api('PUT', path, body);
        const { post: opened } = await (await put('/api/hub/posts', { title: 'Two tabs', body: '<p>v1</p>' })).json();
        const publish = { ...opened, body: '<p>v2</p>', status: 'published' };
        const { post: live } = await (await put('/api/hub/posts', publish)).json();
        const r = await put('/api/hub/posts', { ...opened, excerpt: 'old tab' });
        assert.equal(r.status, 409); assert.match((await r.json()).error, /reload the page/);
        assert.equal((await get('/journal/two-tabs/')).status, 200);
        const again = await put('/api/hub/posts', publish);
        assert.equal(again.status, 200); assert.deepEqual((await again.json()).post, live);
        assert.equal((await put('/api/hub/posts', { ...live, excerpt: 'newest' })).status, 200);

        const { page } = await (await put('/api/hub/pages/apiary', { ...seeded.pages.apiary, updated: undefined })).json();
        const edit = { ...page, intro: 'From the phone.' };
        assert.equal((await put('/api/hub/pages/apiary', edit)).status, 200);
        assert.equal((await put('/api/hub/pages/apiary', { ...page, eyebrow: 'old tab' })).status, 409);
        const same = await put('/api/hub/pages/apiary', edit);
        assert.equal(same.status, 200); assert.equal((await same.json()).page.intro, 'From the phone.');
    });
    await check('a tab whose answer got lost can save again, but an older tab still can\'t', async () => {
        const { post } = await (await api('PUT', '/api/hub/posts', { title: 'Lost answer', body: '<p>v1</p>', from: 'a:1' })).json();
        const { page } = await (await api('PUT', '/api/hub/pages/apiary', { ...seeded.pages.apiary, updated: undefined, from: 'a:2' })).json();
        for (const [path, copy, field] of [['/api/hub/posts', post, 'excerpt'], ['/api/hub/pages/apiary', page, 'intro']]) {
            // Every save here starts from the first copy, as if no answer had arrived since.
            const save = async (from, text) => (await api('PUT', path, { ...copy, [field]: text, from })).status;
            assert.equal(await save('a:3', 'one'), 200);
            assert.equal(await save('a:4', 'one two'), 200);
            assert.equal(await save('a:3', 'one'), 409, 'an earlier save arriving late');
            assert.equal(await save('b:1', 'other tab'), 409);
            assert.equal(await save(undefined, 'no tab'), 409);
            const now = await (await get('/api/hub/content', { headers: await as() })).json();
            assert.equal((path.endsWith('posts') ? now.posts.find(p => p.id === post.id) : now.pages.apiary)[field], 'one two');
        }
    });
    await check('photo uploads accept real images only', async () => {
        const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000100e221bc330000000049454e44ae426082', 'hex');
        const ok = new FormData(); ok.append('file', new Blob([png], { type: 'image/png' }), 'dot.png');
        const r = await api('POST', '/api/hub/media', ok); assert.equal(r.status, 200);
        const { url } = await r.json(); assert.match(url, /^\/media\/[\w.-]+\.png$/);
        const img = await get(url); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
        const fake = new FormData(); fake.append('file', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.png');
        assert.equal((await api('POST', '/api/hub/media', fake)).status, 400);
        const svg = new FormData(); svg.append('file', new Blob(['<svg/>'], { type: 'image/svg+xml' }), 'x.svg');
        assert.equal((await api('POST', '/api/hub/media', svg)).status, 400);
        assert.equal((await get('/media/..%2F..%2Fetc')).status, 404);
    });
    // ---------- Party favors ----------
    const day = d => { const t = new Date(); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
    const request = { jar: 'small', qty: 25, addons: ['dipper', 'label'], assembly: 'assembled', labelText: 'Sam & Alex', eventType: 'Wedding',
        eventDate: day(60), color: 'Sage', notes: 'Pickup please', name: 'Sam Rivera', email: 'sam@example.com', phone: '732-555-0142' };
    const sendQuote = (quote, { logo, website, origin = B } = {}) => {
        const form = new FormData();
        form.append('quote', JSON.stringify(quote));
        if (logo) form.append('logo', logo);
        if (website) form.append('website', website);
        return fetch(B + '/api/favors/quote', { method: 'POST', body: form, headers: origin ? { origin } : {} });
    };
    let quoteId;
    await check('favors: the form page is built and linked from the nav', async () => {
        const page = await text(await get('/favors/'));
        assert.match(page, /id="quote-form"/);
        assert.match(await text(await get('/')), /href="\/favors\/"/);
    });
    await check('favors: requests from other sites are refused', async () => {
        assert.equal((await sendQuote(request, { origin: 'https://evil.example' })).status, 403);
        assert.equal((await sendQuote(request, { origin: null })).status, 403);
    });
    await check('favors: a bad field comes back named', async () => {
        const r = await sendQuote({ ...request, eventDate: day(3) });
        assert.equal(r.status, 400);
        assert.equal((await r.json()).field, 'eventDate');
        const fake = await sendQuote(request, { logo: new File(['<script>alert(1)</script>'], 'logo.png', { type: 'image/png' }) });
        assert.equal((await fake.json()).field, 'logo');
    });
    await check('favors: a request is saved at the server\'s price, with its logo', async () => {
        const png = new File([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')], 'monogram.png', { type: 'image/png' });
        const r = await sendQuote({ ...request, total: 1, perJar: 1 }, { logo: png });
        assert.equal(r.status, 201);
        const body = await r.json();
        assert.match(body.id, /^Q-[2-9A-Z]{6}$/);
        assert.equal(body.total, (500 + 150 + 100 + 100) * 25);
        quoteId = body.id;
    });
    await check('favors: a bot filling the hidden field gets a normal-looking answer and nothing is saved', async () => {
        const r = await sendQuote(request, { website: 'http://spam.example' });
        assert.equal(r.status, 201);
        const body = await r.json();
        assert.match(body.id, /^Q-[2-9A-Z]{6}$/);
        assert.equal(body.total, (500 + 150 + 100 + 100) * 25);
    });
    await check('favors: only owners see requests', async () => {
        assert.equal((await get('/api/hub/favors')).status, 401);
        assert.equal((await get(`/api/hub/favors/${quoteId}/logo`)).status, 401);
        const { quotes } = await (await get('/api/hub/favors', { headers: await as() })).json();
        assert.equal(quotes.length, 1);
        const q = quotes[0];
        assert.equal(q.id, quoteId);
        assert.equal(q.status, 'new');
        assert.equal(q.total, 21250);
        assert.equal(q.phone, '7325550142');
        assert.equal(q.logoName, 'monogram.png');
        assert.equal(q.sender, undefined);
    });
    await check('favors: the logo downloads as a file, never inline', async () => {
        const r = await get(`/api/hub/favors/${quoteId}/logo`, { headers: await as() });
        assert.equal(r.status, 200);
        assert.match(r.headers.get('content-disposition'), /^attachment; filename="Q-[2-9A-Z]{6}-logo\.png"$/);
        assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    });
    await check('favors: Danny approves, marks paid and can undo', async () => {
        const put = async (status, id = quoteId) => api('PUT', `/api/hub/favors/${id}`, { status });
        assert.equal((await (await put('approved')).json()).quote.status, 'approved');
        assert.equal((await (await put('paid')).json()).quote.status, 'paid');
        assert.equal((await put('shipped')).status, 400);
        assert.equal((await (await put('approved')).json()).quote.status, 'approved');
        assert.equal((await (await put('new')).json()).quote.status, 'new');
        assert.equal((await put('paid', 'Q-NOPE00')).status, 404);
        assert.equal((await api('PUT', `/api/hub/favors/${quoteId}`, { status: 'new' }, { origin: 'https://evil.example' })).status, 403);
    });
    await check('favors: the date is measured from the day before New Jersey\'s, for customers further west', async () => {
        const nj = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
        const from = d => { const t = new Date(nj + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
        assert.equal((await sendQuote({ ...request, eventDate: from(12) })).status, 400);
        assert.equal((await sendQuote({ ...request, eventDate: from(13) })).status, 201);
    });
    await check('favors: one sender gets five requests an hour', async () => {
        for (let i = 0; i < 3; i++) assert.equal((await sendQuote(request)).status, 201);
        assert.equal((await sendQuote(request)).status, 429);
    });
    console.log(`\n${n} checks passed`);
} catch (err) {
    console.log(site.log().split('\n').filter(l => /error|Error/.test(l)).slice(-20).join('\n'));
    throw err;
} finally {
    site.stop();
}
