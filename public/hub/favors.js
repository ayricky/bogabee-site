// The hub's Party favors screen: requests from /favors/, newest first, and what Danny does
// with each one. Uses window.Hub from hub.js.
import { JARS, ADDONS, ASSEMBLY, COLORS, money } from '/assets/js/favors-pricing.js';

const { esc, when, dayText, toast, confirm, api } = window.Hub;
const $ = id => document.getElementById(id);
const STATUS = {
    new: { label: 'New', tag: 'gold' },
    approved: { label: 'Approved', tag: '' },
    paid: { label: 'Paid', tag: 'green' },
    declined: { label: 'Declined', tag: 'dim' },
};
const FILTERS = ['new', 'approved', 'paid', 'declined', 'all'];
// What Danny can do with a request in each state: [new status, button text, primary?].
const ACTIONS = {
    new: [['approved', 'Approve', true], ['declined', 'Decline']],
    approved: [['paid', 'Mark paid', true], ['declined', 'Decline'], ['new', 'Move back to new']],
    paid: [['approved', 'Mark unpaid']],
    declined: [['new', 'Reopen']],
};
const DONE = { approved: 'Approved', paid: 'Marked paid', declined: 'Declined', new: 'Moved back to new' };

let quotes = [];
let filter = 'new';
let selected = decodeURIComponent(location.hash.slice(1)) || null;

const tag = s => `<span class="tag ${STATUS[s].tag}">${STATUS[s].label}</span>`;
const daysUntil = iso => {
    const [y, m, d] = iso.split('-').map(Number);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return Math.round((new Date(y, m - 1, d) - today) / 864e5);
};
const countdown = iso => {
    const n = daysUntil(iso);
    return n < 0 ? 'passed' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
};
const phoneText = p => `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`;
const jarShort = q => `${q.qty} × ${JARS[q.jar].name.replace(' jar', '').toLowerCase()}`;

// Open requests first, soonest event first; the event date is Danny's deadline.
const RANK = { new: 0, approved: 1, paid: 2, declined: 3 };
const sorted = list => list.slice().sort((a, b) => (RANK[a.status] - RANK[b.status]) || a.eventDate.localeCompare(b.eventDate) || b.created - a.created);

function render({ focusDetail = false } = {}) {
    const count = s => quotes.filter(q => q.status === s).length;
    // Redrawing drops the focused button, so focus goes to its replacement.
    const at = document.activeElement, focused = at.closest('#chips') ? `[data-filter="${at.dataset.filter}"]` : at.closest('#quotes') ? `[data-id="${at.dataset.id}"]` : '';
    $('chips').innerHTML = FILTERS.map(f => `<button class="chip" type="button" data-filter="${f}" aria-pressed="${f === filter}">${f === 'all' ? 'All' : STATUS[f].label}<span>${f === 'all' ? quotes.length : count(f)}</span></button>`).join('');
    const shown = sorted(quotes.filter(q => filter === 'all' || q.status === filter));
    if (!selected || !quotes.some(q => q.id === selected)) selected = shown[0]?.id || null;
    $('quotes').innerHTML = shown.map(q => `
        <li><button type="button" data-id="${esc(q.id)}" aria-current="${q.id === selected}">
            <span class="q-top"><b>${esc(q.name)}</b><span class="q-total">${money(q.total)}</span></span>
            <small>${esc(q.eventType)} · ${dayText(q.eventDate)} · ${jarShort(q)}</small>
            <small>${tag(q.status)}${when(q.created)}</small>
        </button></li>`).join('');
    $('empty').hidden = shown.length > 0;
    $('empty').textContent = quotes.length ? `No ${filter === 'all' ? '' : STATUS[filter].label.toLowerCase() + ' '}requests.` : 'No requests yet. They show up here when someone sends one from the favors page.';
    if (focused) document.querySelector(focused)?.focus({ preventScroll: true });
    renderDetail(quotes.find(q => q.id === selected), focusDetail);
}

function renderDetail(q, focus) {
    const d = $('detail');
    if (!q) { d.innerHTML = '<p class="empty">Pick a request to see it.</p>'; return; }
    const jar = JARS[q.jar];
    const swatch = q.color ? (COLORS[q.color] || q.color) : '';
    const subject = encodeURIComponent(`Your Bogabee party favors (${q.id})`);
    const row = (dt, dd) => `<div><dt>${dt}</dt><dd>${dd}</dd></div>`;
    d.innerHTML = `
        <div class="panel-head">
            <h2 id="detail-title" tabindex="-1">${esc(q.name)}<small>${esc(q.id)} · sent ${when(q.created)}</small></h2>
            ${tag(q.status)}
        </div>
        <div class="panel-body">
            <dl class="facts">
                ${row('Event', `${esc(q.eventType)}, ${dayText(q.eventDate)} <span class="sub">${countdown(q.eventDate)}</span>`)}
                ${row('Jars', `${q.qty} × ${jar.name} (${jar.size})`)}
                ${row('Add-ons', q.addons.length ? q.addons.map(a => ADDONS[a].name).join(', ') : 'None')}
                ${row('Assembly', ASSEMBLY[q.assembly].name)}
                ${q.color ? row('Color', `<span class="dot" style="background:${esc(swatch)}"></span>${esc(q.color)}`) : ''}
                ${q.logo ? row('Logo', `<a href="/api/hub/favors/${encodeURIComponent(q.id)}/logo" download>${esc(q.logoName || 'Download')}</a>`) : ''}
                ${row('Per jar', money(q.perJar))}
                <div class="total"><dt>Total</dt><dd>${money(q.total)}</dd></div>
            </dl>
            ${q.labelText ? `<div class="callout"><b>Label:</b> ${esc(q.labelText)}</div>` : ''}
            ${q.notes ? `<div class="notes"><h3>Notes</h3><p>${esc(q.notes)}</p></div>` : ''}
            <div class="contact">
                <a class="btn btn-quiet btn-small" href="mailto:${esc(q.email)}?subject=${subject}">Email ${esc(q.email)}</a>
                <a class="btn btn-quiet btn-small" href="tel:+1${esc(q.phone)}">Call ${phoneText(q.phone)}</a>
                <a class="btn btn-quiet btn-small" href="sms:+1${esc(q.phone)}">Text</a>
            </div>
            <div class="acts">${ACTIONS[q.status].map(([to, text, primary]) => `<button type="button" class="btn ${primary ? '' : 'btn-quiet'}" data-to="${to}">${text}</button>`).join('')}</div>
        </div>`;
    if (focus) $('detail-title').focus({ preventScroll: true });
}

async function move(q, to, { undoable = true } = {}) {
    if (to === 'declined' && undoable && !(await confirm({ title: `Decline ${q.name}'s request?`, body: 'It stays in the list under Declined. Let them know by email or text.', ok: 'Decline', danger: true }))) return;
    const from = q.status;
    try {
        const { quote } = await api('PUT', `favors/${encodeURIComponent(q.id)}`, { status: to });
        quotes = quotes.map(x => (x.id === quote.id ? quote : x));
        render({ focusDetail: !undoable || $('detail').contains(document.activeElement) });
        toast(`${DONE[to]}: ${q.name}`, undoable ? { undo: () => move(quote, from, { undoable: false }) } : {});
    } catch (err) {
        toast(err.message, { error: true });
    }
}

$('chips').addEventListener('click', e => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    filter = b.dataset.filter;
    selected = null;
    render();
});
$('quotes').addEventListener('click', e => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    selected = b.dataset.id;
    history.replaceState(null, '', '#' + encodeURIComponent(selected));
    render({ focusDetail: matchMedia('(max-width: 1080px)').matches });
    if (matchMedia('(max-width: 1080px)').matches) $('detail').scrollIntoView({ block: 'start' });
});
$('detail').addEventListener('click', e => {
    const b = e.target.closest('[data-to]');
    const q = quotes.find(x => x.id === selected);
    if (b && q) move(q, b.dataset.to);
});

try {
    ({ quotes } = await api('GET', 'favors'));
    // A link to one request (from the owner's email) opens it whatever its status.
    const linked = quotes.find(q => q.id === selected);
    if (linked) filter = linked.status;
    else if (!quotes.some(q => q.status === 'new') && quotes.length) filter = 'all';
    render();
} catch (err) {
    $('load-err').textContent = err.message;
    $('load-err').hidden = false;
} finally {
    $('layout').removeAttribute('aria-busy');
}
