// The owner hub in a real browser, against `wrangler pages dev` (see harness.mjs): writing,
// publishing, renaming and deleting a post, editing the Apiary page, the coming-soon screens,
// errors from the API, accessibility (axe) and layout, at desktop and phone sizes.
//   node tests/hub-browser.mjs            (SHOTS=<dir> also saves screenshots)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { startSite } from './harness.mjs';

const site = await startSite();
const { B } = site;
const SHOTS = process.env.SHOTS;
// A 4x3 PNG to upload.
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000040000000308020000003b9639910000001049444154789c6338b140038e18707200755612c19daaee080000000049454e44ae426082', 'hex');
const SCREENS = ['/hub/', '/hub/apiary/', '/hub/orders/', '/hub/events/', '/hub/favors/', '/hub/hubspot/'];

const browser = await chromium.launch();
let n = 0;
const check = async (name, fn) => { await fn(); n++; console.log('ok', name); };

async function owner(viewport) {
    const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
    const jwt = await site.token();
    // The Access header goes to this site only, as Cloudflare Access would add it.
    await ctx.route(`${B}/**`, route => route.continue({ headers: { ...route.request().headers(), 'cf-access-jwt-assertion': jwt } }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', m => { if (m.type() === 'error' && !/status of 400/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    return { ctx, page, errors, jwt };
}
const toast = page => page.locator('.toast:not([hidden])');
const confirmYes = page => page.locator('dialog[open] button[value="yes"]').click();
const apiContent = async (page, jwt) => (await page.request.get(`${B}/api/hub/content`, { headers: { 'cf-access-jwt-assertion': jwt } })).json();
const status = async (page, path) => (await page.request.get(B + path, { maxRedirects: 0 })).status();

async function axeAndLayout(page, label) {
    for (const path of SCREENS) {
        await page.goto(B + path);
        await page.locator('.hub-side .hub-brand').waitFor();
        await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
        const { violations } = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(violations.map(v => `${v.id}: ${v.nodes.map(x => x.target).join(' ')}`), [], `${label} ${path}`);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(over <= 0, `${label} ${path} scrolls sideways by ${over}px`);
        assert.equal(await page.locator('meta[name="robots"][content="noindex"]').count(), 1);
    }
}

try {
    for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
        const { ctx, page, errors, jwt } = await owner(viewport);
        const title = `Spring splits ${label}`, slug = `spring-splits-${label}`;

        await check(`${label}: the Journal opens`, async () => {
            await page.goto(B + '/hub/');
            await page.locator('#posts').waitFor();
            // The site launches with no posts, so the hub opens a new one to write.
            // (The phone run sees the desktop run's posts.)
            if (label === 'desktop') await page.locator('#posts').getByText('Not saved').waitFor();
        });

        let id;
        await check(`${label}: a draft with a heading, bold text and an uploaded photo`, async () => {
            await page.click('#new-post');
            await page.fill('#title', title);
            assert.equal(await page.inputValue('#slug'), slug);
            const area = page.locator('#body .rte-area');
            await area.click();
            await page.keyboard.type('Splitting hives');
            await page.click('#body [data-block="h2"]');
            await page.keyboard.press('End');
            await page.keyboard.press('Enter');
            await page.click('#body [data-cmd="bold"]');
            await page.keyboard.type('strong words');
            await page.click('#body [data-image]');
            await page.locator('dialog[open] input[type=file]').setInputFiles({ name: 'frame.png', mimeType: 'image/png', buffer: PNG });
            await page.locator('dialog[open] .up-name').getByText('frame.png').waitFor();
            await page.fill('dialog[open] [name=alt]', 'A frame of comb');
            await confirmYes(page);
            await page.click('#save-draft');
            await toast(page).getByText('Draft saved').waitFor();
            const post = (await apiContent(page, jwt)).posts.find(p => p.title === title);
            id = post.id;
            assert.equal(post.status, 'draft');
            assert.match(post.body, /<h2>Splitting hives<\/h2>/);
            assert.match(post.body, /<(strong|b)>strong words<\/(strong|b)>/);
            assert.match(post.body, /<img src="\/media\/[\w.-]+\.jpg" alt="A frame of comb">/);
            assert.equal(await status(page, `/journal/${slug}/`), 404);
        });

        await check(`${label}: Preview shows the draft`, async () => {
            const [tab] = await Promise.all([ctx.waitForEvent('page'), page.click('#preview')]);
            await tab.waitForURL(`**/hub/preview/${id}`);
            await tab.getByText('Draft preview, not published').waitFor();
            await tab.close();
        });

        await check(`${label}: publishing puts it on the Journal`, async () => {
            await page.click('#publish');
            await toast(page).getByText('Post published').waitFor();
            assert.equal(await status(page, `/journal/${slug}/`), 200);
            assert.match(await (await page.request.get(B + '/journal/')).text(), new RegExp(title));
            assert.equal(await page.locator('#view').getAttribute('href'), `/journal/${slug}/`);
        });

        await check(`${label}: a new address keeps the old one working`, async () => {
            await page.click('#slug-change');
            await confirmYes(page);
            await page.fill('#slug', `${slug}-renamed`);
            await page.locator('#slug').dispatchEvent('change');
            await page.click('#publish');
            await toast(page).getByText('Post updated').waitFor();
            const old = await page.request.get(`${B}/journal/${slug}/`, { maxRedirects: 0 });
            assert.equal(old.status(), 301);
            assert.equal(new URL(old.headers().location, B).pathname, `/journal/${slug}-renamed/`);
        });

        await check(`${label}: deleting takes it off the site`, async () => {
            await page.click('#delete');
            await confirmYes(page);
            await toast(page).getByText('Post deleted').waitFor();
            assert.equal(await status(page, `/journal/${slug}-renamed/`), 404);
            assert.equal(await page.locator('#posts').getByText(title).count(), 0);
        });

        await check(`${label}: the API's error shows when a save fails`, async () => {
            await page.click('#new-post');
            await page.click('#save-draft');
            await toast(page).getByText('Give the post a title.').waitFor();
            await page.fill('#title', `Kept ${label}`);
            await page.click('#save-draft');
            await toast(page).getByText('Draft saved').waitFor();
        });

        await check(`${label}: the Apiary page edits show on the site`, async () => {
            await page.goto(B + '/hub/apiary/');
            await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
            const headline = `Our hives, ${label}.`;
            await page.fill('[data-key="title"]', headline);
            if (viewport.width >= 1320) {
                const frame = page.frameLocator('#frame iframe');
                await frame.getByRole('heading', { name: headline }).waitFor();
                assert.equal(await page.locator('#frame iframe').getAttribute('sandbox'), '');
            }
            await page.click('#save');
            await toast(page).getByText('Apiary page published').waitFor();
            assert.match(await (await page.request.get(B + '/apiary/')).text(), new RegExp(headline.replace('.', '\\.')));
        });

        await check(`${label}: a customer builds favors and sends the request`, async () => {
            const cust = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
            const p = await cust.newPage();
            const custErrors = [];
            p.on('console', m => { if (m.type() === 'error' && !/status of 400/.test(m.text())) custErrors.push(m.text()); });
            p.on('pageerror', e => custErrors.push(e.message));
            await p.goto(B + '/favors/');
            const { violations } = await new AxeBuilder({ page: p }).analyze();
            assert.deepEqual(violations.map(v => `${v.id}: ${v.nodes.map(x => x.target).join(' ')}`), [], `${label} /favors/`);
            assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} /favors/ scrolls sideways`);

            // Sending it empty points at the first missing field.
            await p.click('#submit');
            await p.locator('#err-eventType').waitFor();
            assert.equal(await p.evaluate(() => document.activeElement.id), 'eventType');

            await p.locator('label.choice', { hasText: 'Classic jar' }).click();
            await p.locator('label.choice', { hasText: 'Custom label' }).click();
            await p.fill('#labelText', 'Sam & Alex 6.12');
            await p.click('.quick button[data-qty="50"]');
            assert.equal(await p.textContent('#total'), '$500');
            await p.selectOption('#eventType', 'Wedding');
            assert.equal(await p.locator('#err-eventType').isHidden(), true);
            const date = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
            await p.fill('#eventDate', date);
            await p.locator('label.swatch', { hasText: 'Sage' }).click();
            await p.setInputFiles('#logo', { name: 'monogram.png', mimeType: 'image/png', buffer: PNG });
            await p.fill('#name', `Sam ${label}`);
            await p.fill('#email', 'sam@example.com');
            await p.fill('#phone', '(732) 555-0142');
            await p.click('#submit');
            await p.locator('#done').getByText('We have your request.').waitFor();
            assert.match(await p.textContent('#done'), /50 × Classic jar \(8 oz\)[\s\S]*\$500/);
            if (SHOTS) await p.screenshot({ path: `${SHOTS}/favors-done-${label}.png` });
            assert.deepEqual(custErrors, []);
            await cust.close();
        });

        await check(`${label}: the request shows in the hub and Danny approves it`, async () => {
            await page.goto(B + '/hub/favors/');
            await page.locator('#quotes button', { hasText: `Sam ${label}` }).click();
            await page.locator('#detail').getByText('Sam & Alex 6.12').waitFor();
            assert.match(await page.textContent('#detail'), /monogram\.png/);
            await page.locator('#detail button', { hasText: 'Approve' }).click();
            await toast(page).getByText(`Approved: Sam ${label}`).waitFor();
            assert.equal(await page.locator('#detail .tag').textContent(), 'Approved');
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/hub-favors-${label}.png` });
        });

        await check(`${label}: declining asks first, and undoing a reopen doesn't`, async () => {
            await page.locator('#detail button', { hasText: 'Decline' }).click();
            await confirmYes(page);
            await toast(page).getByText(`Declined: Sam ${label}`).waitFor();
            await page.locator('#detail button', { hasText: 'Reopen' }).click();
            await toast(page).getByText(`Moved back to new: Sam ${label}`).waitFor();
            await toast(page).locator('.toast-undo').click();
            await page.locator('#detail .tag', { hasText: 'Declined' }).waitFor();
            assert.equal(await page.locator('dialog[open]').count(), 0);
        });

        await check(`${label}: markup a customer types shows as text in the hub`, async () => {
            const quote = { jar: 'small', qty: 25, addons: [], assembly: 'assembled', labelText: '', eventType: 'Birthday party',
                eventDate: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10), color: 'Sage', notes: '',
                name: `&lt;img src=x onerror=window.pwned=1&gt; ${label}`, email: 'x@example.com', phone: '732-555-0142' };
            const r = await page.request.post(B + '/api/favors/quote', { headers: { origin: B }, multipart: { quote: JSON.stringify(quote) } });
            assert.equal(r.status(), 201, await r.text());
            await page.goto(B + '/hub/favors/');
            await page.locator('#quotes button', { hasText: `<img src=x onerror=window.pwned=1> ${label}` }).click();
            await page.locator('#detail h2', { hasText: '<img src=x' }).waitFor();
            assert.equal(await page.evaluate(() => window.pwned), undefined);
            assert.equal(await page.locator('#quotes img, #detail img').count(), 0);
        });

        await check(`${label}: the coming-soon screens load`, async () => {
            for (const path of SCREENS.slice(2).filter(s => s !== '/hub/favors/')) {
                await page.goto(B + path);
                await page.getByText('Coming soon').waitFor();
            }
        });

        await check(`${label}: no axe violations, no sideways scrolling`, () => axeAndLayout(page, label));

        if (SHOTS) {
            if (label === 'desktop') {
                await page.goto(B + '/hub/');
                await page.locator('#posts button[data-id]').nth(1).click();
                await page.screenshot({ path: `${SHOTS}/journal-desktop.png` });
                await page.goto(B + '/hub/apiary/');
                await page.frameLocator('#frame iframe').locator('h1').waitFor();
                await page.waitForTimeout(500);
                await page.screenshot({ path: `${SHOTS}/apiary-desktop.png` });
            } else {
                await page.goto(B + '/hub/');
                await page.locator('#posts button[data-id]').first().waitFor();
                await page.screenshot({ path: `${SHOTS}/journal-phone.png` });
            }
        }

        await check(`${label}: no console errors`, async () => assert.deepEqual(errors, []));
        await ctx.close();
    }

    // ---------- Slow saves, links, pasting and leaving: desktop only ----------
    const { ctx, page, errors, jwt } = await owner({ width: 1440, height: 900 });
    const area = page.locator('#body .rte-area');
    const put = async post => (await (await page.request.put(`${B}/api/hub/posts`, { headers: { 'cf-access-jwt-assertion': jwt, origin: B }, data: post })).json()).post;
    const stored = async id => (await apiContent(page, jwt)).posts.find(p => p.id === id);
    const open = async path => { await page.goto(B + path); await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]')); };
    const pick = title => page.locator('#posts button[data-id]', { hasText: title }).click();
    // Runs fn while the hub's next `method` request waits, then lets it through.
    async function during(method, start, fn) {
        let go;
        const gate = new Promise(r => { go = r; });
        const hold = async route => { if (route.request().method() === method) await gate; await route.fallback(); };
        await page.route('**/api/hub/**', hold);
        const sent = page.waitForRequest(r => r.method() === method && r.url().includes('/api/hub/'));
        await start(); await sent; await fn(); go();
        return () => page.unroute('**/api/hub/**', hold);
    }
    const pasteInto = (type, data) => page.evaluate(async ([type, data]) => {
        const dt = new DataTransfer();
        if (type === 'photo') dt.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'x.png', { type: 'image/png' }));
        else dt.setData(type, data);
        document.querySelector('#body .rte-area').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, [type, data]);

    await check('text typed during a save stays, as unsaved changes', async () => {
        await open('/hub/');
        await page.click('#new-post');
        await page.fill('#title', 'Slow save');
        await area.click();
        await page.keyboard.type('One.');
        let end = await during('PUT', () => page.click('#save-draft'), async () => { await area.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' Two.'); });
        await toast(page).getByText('Draft saved').waitFor();
        await end();
        assert.equal(await page.textContent('#state'), 'Unsaved changes');
        await page.keyboard.type(' Three.');
        await page.click('#save-draft');
        await page.locator('#state', { hasText: 'Draft' }).waitFor();
        const mine = (await apiContent(page, jwt)).posts.filter(p => p.title === 'Slow save');
        assert.deepEqual(mine.map(p => p.body), ['<p>One. Two. Three.</p>']);

        await open('/hub/apiary/');
        await page.fill('[data-key="title"]', 'Slow page.');
        end = await during('PUT', () => page.click('#save'), () => page.fill('[data-key="intro"]', 'Typed late.'));
        await toast(page).getByText('Apiary page published').waitFor();
        await end();
        assert.equal(await page.inputValue('[data-key="intro"]'), 'Typed late.');
        assert.equal(await page.textContent('#state'), 'Unsaved changes');
    });

    await check('a post opened during another\'s save or delete stays open', async () => {
        const a = await put({ title: 'Going', body: '<p>A</p>' }), b = await put({ title: 'Staying', body: '<p>B</p>' });
        await open(`/hub/?post=${a.id}`);
        await page.fill('#excerpt', 'saved');
        let end = await during('PUT', () => page.click('#save-draft'), async () => { await pick('Staying'); await confirmYes(page); await page.fill('#excerpt', 'typed'); });
        await toast(page).getByText('Draft saved').waitFor();
        await end();
        assert.deepEqual([await page.inputValue('#title'), await page.inputValue('#excerpt')], ['Staying', 'typed']);
        assert.equal((await stored(a.id)).excerpt, 'saved');

        await open(`/hub/?post=${a.id}`);
        end = await during('DELETE', async () => { await page.click('#delete'); await confirmYes(page); }, async () => { await pick('Staying'); await page.fill('#excerpt', 'typed'); });
        await toast(page).getByText('Post deleted').waitFor();
        await end();
        assert.deepEqual([await page.inputValue('#title'), await page.inputValue('#excerpt')], ['Staying', 'typed']);
        assert.equal(await page.locator('#posts button', { hasText: 'Going' }).count(), 0);
        assert.equal(await page.locator('#posts button', { hasText: 'Staying' }).count(), 1);
        assert.equal((await stored(b.id)).title, 'Staying');
    });

    await check('a save from an old tab is refused and the form stays filled', async () => {
        const { id } = await put({ title: 'Two tabs', body: '<p>v1</p>' });
        await open(`/hub/?post=${id}`);
        await put({ ...(await stored(id)), body: '<p>v2</p>', status: 'published' });
        await page.fill('#excerpt', 'typed here');
        await page.click('#save-draft');
        await toast(page).getByText('This was changed in another tab').waitFor();
        assert.deepEqual([await page.inputValue('#excerpt'), await page.textContent('#state')], ['typed here', 'Unsaved changes']);
        assert.deepEqual([(await stored(id)).status, (await stored(id)).body], ['published', '<p>v2</p>']);

        await open('/hub/apiary/');
        const { pages } = await apiContent(page, jwt);
        await page.request.put(`${B}/api/hub/pages/apiary`, { headers: { 'cf-access-jwt-assertion': jwt, origin: B }, data: { ...pages.apiary, intro: 'From the phone.' } });
        await page.fill('[data-key="eyebrow"]', 'typed here');
        await page.click('#save');
        await toast(page).getByText('This was changed in another tab').waitFor();
        assert.equal(await page.inputValue('[data-key="eyebrow"]'), 'typed here');
        assert.equal((await apiContent(page, jwt)).pages.apiary.intro, 'From the phone.');
        errors.splice(0, errors.length, ...errors.filter(e => !/status of 409/.test(e)));
    });

    await check('after a save whose answer got lost, the same tab can save again', async () => {
        // The save reaches the server; the answer never comes back.
        const lose = async r => { await r.fetch({ headers: { ...r.request().headers(), 'cf-access-jwt-assertion': jwt } }); await r.abort(); };
        const { id } = await put({ title: 'Lost answer', body: '<p>v1</p>' });
        for (const [path, field, button, api, done] of [[`/hub/?post=${id}`, '#excerpt', '#save-draft', '**/api/hub/posts', 'Draft saved'], ['/hub/apiary/', '[data-key="intro"]', '#save', '**/api/hub/pages/apiary', 'Apiary page published']]) {
            await open(path);
            await page.route(api, lose);
            await page.fill(field, 'One.');
            await page.click(button);
            await toast(page).getByText('Could not reach the site.').waitFor();
            await page.unroute(api, lose);
            await page.fill(field, 'One. Two.');
            await page.click(button);
            await toast(page).getByText(done).waitFor();
        }
        const { pages } = await apiContent(page, jwt);
        assert.deepEqual([(await stored(id)).excerpt, pages.apiary.intro], ['One. Two.', 'One. Two.']);
        errors.splice(0, errors.length, ...errors.filter(e => !/ERR_FAILED/.test(e)));
    });

    await check('undoing an unpublish brings back that post as it was', async () => {
        const a = await put({ title: 'Was live', excerpt: 'First', status: 'published' }), b = await put({ title: 'Not ready' });
        await open(`/hub/?post=${a.id}`);
        await page.fill('#excerpt', 'Half fin');
        await page.click('#unpublish');
        await confirmYes(page);
        await toast(page).getByText('Post unpublished').waitFor();
        assert.equal(await page.inputValue('#excerpt'), 'Half fin');
        assert.equal(await page.textContent('#state'), 'Unsaved changes');
        await pick('Not ready');
        await confirmYes(page);
        await toast(page).locator('.toast-undo').click();
        await toast(page).getByText('Post published again').waitFor();
        assert.deepEqual([(await stored(a.id)).status, (await stored(a.id)).excerpt, (await stored(b.id)).status], ['published', 'First', 'draft']);
        assert.equal(await page.inputValue('#title'), 'Not ready');
    });

    await check('Undo waits for a save on its way, and typing during Undo stays', async () => {
        const { id } = await put({ title: 'Undo in turn', excerpt: 'Old', status: 'published' });
        const unpublish = async () => { await page.click('#unpublish'); await confirmYes(page); await toast(page).getByText('Post unpublished').waitFor(); };
        let puts = 0;
        const count = r => { if (r.method() === 'PUT') puts++; };
        await open(`/hub/?post=${id}`);
        await page.fill('#excerpt', 'New');
        await unpublish();
        page.on('request', count);
        let end = await during('PUT', () => page.click('#save-draft'), async () => { await page.click('.toast-undo'); await page.waitForTimeout(300); assert.equal(puts, 1); });
        await toast(page).getByText('Post published again').waitFor();
        await end();
        page.off('request', count);
        assert.deepEqual([(await stored(id)).status, (await stored(id)).excerpt, await page.inputValue('#excerpt')], ['published', 'New', 'New']);

        await unpublish();
        end = await during('PUT', () => page.click('.toast-undo'), () => page.fill('#excerpt', 'Newer'));
        await toast(page).getByText('Post published again').waitFor();
        await end();
        assert.deepEqual([(await stored(id)).excerpt, await page.inputValue('#excerpt'), await page.textContent('#state')], ['New', 'Newer', 'Unsaved changes']);
    });

    await check('Enter confirms a link or photo, and the cursor alone changes a whole link', async () => {
        const { id } = await put({ title: 'Links', body: '<p>see <a href="/apiary/">our hives</a> today</p>' });
        const edit = async (value, press) => {
            await open(`/hub/?post=${id}`);
            await page.evaluate(() => { const a = document.querySelector('#body .rte-area'); a.focus(); getSelection().collapse(a.querySelector('a').firstChild, 4); });
            await page.click('#body [data-link]');
            if (value !== null) await page.fill('dialog[open] [name=url]', value);
            await press();
            await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 5000 });
            return area.innerHTML();
        };
        assert.equal(await edit('https://example.com/new', () => page.keyboard.press('Enter')), '<p>see <a href="https://example.com/new">our hives</a> today</p>');
        assert.equal(await edit('https://example.com/new', () => page.click('dialog[open] [value="no"]')), '<p>see <a href="/apiary/">our hives</a> today</p>');
        // Neither an empty address nor a path on this site stops the link from being removed.
        for (const value of ['', null]) assert.equal(await edit(value, () => page.click('dialog[open] [value="remove"]')), '<p>see our hives today</p>');
        // The cursor goes back where it was, and the browser's own undo still works.
        await page.keyboard.type('!');
        assert.equal(await area.innerHTML(), '<p>see our !hives today</p>');
        await edit('https://example.com/new', () => page.keyboard.press('Enter'));
        await page.keyboard.type('!');
        assert.equal(await area.innerHTML(), '<p>see <a href="https://example.com/new">our !hives</a> today</p>');
        await page.keyboard.press('Control+z');
        await page.keyboard.press('Control+z');
        assert.equal(await area.innerHTML(), '<p>see <a href="/apiary/">our hives</a> today</p>');
        await page.click('#body [data-image]');
        await page.click('dialog[open] [data-photo="danny"]');
        await page.fill('dialog[open] [name=caption]', 'Danny');
        await page.keyboard.press('Enter');
        await area.locator('figcaption', { hasText: 'Danny' }).waitFor({ timeout: 5000 });
    });

    await check('text pasted from Google Docs isn\'t bold', async () => {
        await open('/hub/');
        await page.click('#new-post');
        await area.click();
        await pasteInto('text/html', '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><span style="font-weight:400">One line, </span></b><b>loud</b>');
        assert.equal(await area.innerHTML(), '<p>One line, <b>loud</b></p>');
    });

    await check('a pasted photo lands only in the post it was pasted into', async () => {
        const a = await put({ title: 'Photo here', body: '<p>A</p>' }); await put({ title: 'Not here', body: '<p>B</p>' });
        const uploaded = () => page.waitForResponse(r => r.url().endsWith('/api/hub/media'));
        await open(`/hub/?post=${a.id}`);
        await area.click();
        let done = uploaded();
        let end = await during('POST', () => pasteInto('photo', PNG.toString('base64')), () => pick('Not here'));
        await done; await end();
        await page.waitForTimeout(300);
        assert.equal(await area.innerHTML(), '<p>B</p>');
        // Saving the post meanwhile doesn't lose it.
        await open(`/hub/?post=${a.id}`);
        await page.fill('#excerpt', 'x');
        await area.click();
        end = await during('POST', () => pasteInto('photo', PNG.toString('base64')), async () => { await page.click('#save-draft'); await toast(page).getByText('Draft saved').waitFor(); });
        await area.locator('img').waitFor();
        await end();
    });

    await check('leaving with unsaved changes asks first, once', async () => {
        await open('/hub/orders/');
        const native = [];
        page.on('dialog', d => native.push(d.type()));
        for (const [path, field] of [['/hub/', '#title'], ['/hub/apiary/', '[data-key="title"]']]) {
            await open(path);
            await page.fill(field, 'Unsaved');
            await page.locator('.hub-nav a', { hasText: 'Orders' }).click();
            await page.locator('dialog[open]').getByText('Discard your changes?').waitFor({ timeout: 5000 });
            await page.click('dialog[open] [value="no"]');
            assert.equal(await page.inputValue(field), 'Unsaved');
            await page.locator('.hub-nav a', { hasText: 'Orders' }).click();
            await confirmYes(page);
            await page.waitForURL('**/hub/orders/');
        }
        assert.deepEqual(native, []);
    });

    await check('an ended session says so', async () => {
        await open('/hub/');
        await page.click('#new-post');
        await page.fill('#title', 'Signed out');
        // Cloudflare Access: 401 to a request that says it comes from a script, otherwise a redirect to its sign-in.
        const access = r => (r.request().headers()['x-requested-with'] === 'XMLHttpRequest' ? r.fulfill({ status: 401 }) : r.abort());
        await page.route('**/api/hub/posts', access);
        await page.click('#save-draft');
        await toast(page).getByText('You were signed out.').waitFor({ timeout: 5000 });
        await page.unroute('**/api/hub/posts', access);
        errors.splice(0, errors.length, ...errors.filter(e => !/status of 401/.test(e)));
    });

    await check('choosing by keyboard keeps the focus', async () => {
        const focus = () => page.evaluate(() => document.activeElement.dataset.id || document.activeElement.dataset.filter || document.activeElement.id);
        await open('/hub/');
        const post = page.locator('#posts button[data-id]').nth(2);
        const id = await post.getAttribute('data-id');
        await post.press('Enter');
        await page.locator(`#posts [data-id="${id}"][aria-current="true"]`).waitFor();
        assert.equal(await focus(), id);
        await open('/hub/favors/');
        await page.locator('#chips [data-filter="all"]').press('Enter');
        assert.equal(await focus(), 'all');
        const quote = page.locator('#quotes button').nth(1);
        const quoteId = await quote.getAttribute('data-id');
        await quote.press('Enter');
        assert.equal(await focus(), quoteId);
        await page.locator('#detail [data-to]').first().press('Enter');
        await toast(page).locator('.toast-undo').waitFor();
        assert.equal(await focus(), 'detail-title');
    });

    await check('no console errors in those', async () => assert.deepEqual(errors, []));
    await ctx.close();

    // ---------- Public pages ----------
    await check('going back to the favors form shows the price of what is chosen', async () => {
        const p = await (await browser.newContext()).newPage();
        await p.goto(B + '/favors/');
        await p.locator('label.choice', { hasText: 'Classic jar' }).click();
        await p.locator('label.choice', { hasText: 'Custom label' }).click();
        await p.click('.quick button[data-qty="50"]');
        await p.setInputFiles('#logo', { name: 'monogram.png', mimeType: 'image/png', buffer: PNG });
        const total = await p.textContent('#total');
        await p.goto(B + '/apiary/');
        await p.goBack();
        assert.equal(await p.locator('[name=jar][value=classic]').isChecked(), true);
        assert.deepEqual([await p.textContent('#total'), await p.locator('#label-details').isVisible()], [total, true]);
        assert.equal(await p.textContent('#logo-name'), await p.evaluate(() => document.getElementById('logo').files[0]?.name || 'Choose a file'));
        await p.context().close();
    });

    await check('the price bar never covers the field in use', async () => {
        for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 844, height: 390 }, { width: 720, height: 450 }]) {
            const p = await (await browser.newContext({ viewport, reducedMotion: 'reduce' })).newPage();
            await p.goto(B + '/favors/');
            await p.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
            await p.locator('[name=jar]:checked').focus();
            const covered = [];
            for (let id = ''; id !== 'phone';) {
                await p.keyboard.press('Tab');
                await p.waitForTimeout(30);
                const at = await p.evaluate(() => {
                    const el = document.activeElement, box = (el.type === 'file' ? el.nextElementSibling : el).getBoundingClientRect();
                    // A tall text box only has to show the line being written.
                    return { id: el.id || el.name || el.textContent, over: Math.round(Math.min(box.bottom, box.top + 40) - document.getElementById('summary').getBoundingClientRect().top) };
                });
                id = at.id;
                if (at.over > 0) covered.push(at);
            }
            assert.deepEqual(covered, [], `${viewport.width}x${viewport.height}`);
            await p.context().close();
        }
    });

    await check('a long web address in a post doesn\'t widen the page', async () => {
        const ctx = await browser.newContext({ viewport: { width: 320, height: 640 } });
        const headers = { 'cf-access-jwt-assertion': await site.token(), origin: B };
        const url = 'https://www.instagram.com/p/' + 'DSkq3x7jUeZ'.repeat(8);
        await ctx.request.put(`${B}/api/hub/posts`, { headers, data: { title: 'Long address', status: 'published', body: `<p><a href="${url}">${url}</a></p>` } });
        const p = await ctx.newPage();
        await p.goto(B + '/journal/long-address/');
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await ctx.close();
    });

    await check('with reduced motion the bee is drawn once, and again on resize', async () => {
        const p = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
        await p.addInitScript(() => { window.frames60 = 0; const raf = requestAnimationFrame; window.requestAnimationFrame = f => { window.frames60++; return raf(f); }; });
        await p.goto(B + '/journal/');
        await p.locator('.b2.landed').waitFor();
        const at = () => p.evaluate(() => document.querySelector('.b2').style.transform);
        await p.waitForTimeout(300);
        const [frames, was] = [await p.evaluate(() => window.frames60), await at()];
        await p.waitForTimeout(500);
        assert.equal(await p.evaluate(() => window.frames60), frames);
        await p.setViewportSize({ width: 700, height: 600 });
        await p.waitForFunction(t => document.querySelector('.b2').style.transform !== t, was);
        await p.context().close();
    });

    await check('signed-out visitors get no hub', async () => {
        const ctx = await browser.newContext();
        const res = await (await ctx.newPage()).goto(B + '/hub/');
        assert.equal(res.status(), 401);
        await ctx.close();
    });
    console.log(`\n${n} checks passed`);
} catch (err) {
    console.log(site.log().split('\n').filter(l => /error|Error/.test(l)).slice(-20).join('\n'));
    throw err;
} finally {
    await browser.close();
    site.stop();
}
