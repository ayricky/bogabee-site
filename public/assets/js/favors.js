// The /favors/ form: live pricing, field checks, and sending the request.
import { JARS, ADDONS, MIN_QTY, MAX_QTY, STEP, price, money, earliestDate } from './favors-pricing.js';

const $ = id => document.getElementById(id);
const form = $('quote-form');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const localDay = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const minDate = earliestDate(localDay(new Date()));
$('eventDate').min = minDate;

function state() {
    const color = form.querySelector('[name=color]:checked');
    const qty = parseInt($('qty').value, 10);
    return {
        jar: form.querySelector('[name=jar]:checked').value,
        qty: Number.isInteger(qty) ? qty : 0,
        addons: [...form.querySelectorAll('[name=addon]:checked')].map(i => i.value),
        assembly: form.querySelector('[name=assembly]:checked').value,
        labelText: $('labelText').value.trim(),
        eventType: $('eventType').value,
        eventDate: $('eventDate').value,
        color: color ? (color.value === 'custom' ? $('custom-color').value : color.value) : '',
        notes: $('notes').value.trim(),
        name: $('name').value.trim(),
        email: $('email').value.trim(),
        phone: $('phone').value.trim(),
    };
}

function render() {
    const s = state();
    const p = price({ ...s, qty: Math.max(s.qty, MIN_QTY) });
    $('lines').innerHTML = p.lines.map(l => `<li><span>${esc(l.label)}</span><span>${l.each ? money(l.each) : 'Included'}</span></li>`).join('');
    $('per-jar').textContent = money(p.perJar);
    $('qty-out').textContent = `× ${Math.max(s.qty, MIN_QTY)}`;
    $('total').textContent = money(p.total);
    $('label-details').hidden = !s.addons.includes('label');
    $('qty-hint').classList.toggle('warn', s.qty < MIN_QTY || s.qty > MAX_QTY);
    document.querySelectorAll('.quick button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.qty === s.qty)));
}

// Typed amounts round to the nearest five, never under the minimum.
function setQty(n) {
    $('qty').value = Math.min(MAX_QTY, Math.max(MIN_QTY, Math.round((n || MIN_QTY) / STEP) * STEP));
    render();
}
document.querySelectorAll('.step-btn').forEach(b => b.addEventListener('click', () => {
    const cur = parseInt($('qty').value, 10) || MIN_QTY;
    setQty(+b.dataset.step > 0 ? Math.floor(cur / STEP) * STEP + STEP : Math.ceil(cur / STEP) * STEP - STEP);
}));
document.querySelectorAll('.quick button').forEach(b => b.addEventListener('click', () => setQty(+b.dataset.qty)));
$('qty').addEventListener('change', () => setQty(parseInt($('qty').value, 10)));

function showLogo() {
    const f = $('logo').files[0];
    $('logo-name').textContent = f ? f.name : 'Choose a file';
    $('logo').closest('.upload').classList.toggle('has-file', Boolean(f));
}
$('logo').addEventListener('change', showLogo);
const custom = form.querySelector('[name=color][value=custom]');
const showCustom = () => $('custom-dot').style.setProperty('--c', $('custom-color').value);
$('custom-color').addEventListener('input', () => { showCustom(); custom.checked = true; });
form.addEventListener('input', render);
form.addEventListener('change', render);

$('detail-toggle').addEventListener('click', () => {
    const open = $('summary').classList.toggle('open');
    $('detail-toggle').setAttribute('aria-expanded', String(open));
    $('detail-toggle').textContent = open ? 'Hide details' : 'Details';
});

// ---------- Errors, shown under the field they belong to ----------
function showError(field, message) {
    const el = $('err-' + field);
    if (!el) return false;
    const input = $(el.dataset.for);
    el.textContent = message;
    el.hidden = false;
    if (input) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', el.id); }
    return input || el;
}
function clearError(el) {
    el.hidden = true;
    const input = $(el.dataset.for);
    if (input) { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); }
    if (input && input.id === 'qty') input.setAttribute('aria-describedby', 'qty-hint');
}
function focusOn(el) {
    el.focus({ preventScroll: true });
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
}
// An error clears as soon as its field changes.
form.addEventListener('input', e => {
    const id = e.target.getAttribute('aria-describedby');
    if (id && id.startsWith('err-')) clearError($(id));
});
$('logo').addEventListener('change', () => clearError($('err-logo')));

function check(s) {
    const f = $('logo').files[0];
    const rules = [
        ['qty', s.qty >= MIN_QTY && s.qty <= MAX_QTY, `Choose between ${MIN_QTY} and ${MAX_QTY.toLocaleString('en-US')} jars.`],
        ['labelText', !s.addons.includes('label') || s.labelText.length > 0, 'Write what the label should say.'],
        ['eventType', Boolean(s.eventType), 'Choose the event type.'],
        ['eventDate', Boolean(s.eventDate) && s.eventDate >= minDate, 'Pick a date at least two weeks out. For sooner, message us on Instagram.'],
        ['logo', !f || f.size <= 10 * 1024 * 1024, 'That file is over 10 MB. Try a smaller one.'],
        ['name', s.name.length > 1, 'Enter your name.'],
        ['email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email), 'Enter your email.'],
        ['phone', s.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length === 10, 'Enter a 10-digit phone number.'],
    ];
    document.querySelectorAll('.error').forEach(clearError);
    let first = null;
    for (const [field, ok, message] of rules) if (!ok) first = first || showError(field, message);
    if (first) focusOn(first);
    return !first;
}

// ---------- Sending ----------
form.addEventListener('submit', async e => {
    e.preventDefault();
    $('form-error').hidden = true;
    const s = state();
    if (!check(s)) return;
    const body = new FormData();
    body.append('quote', JSON.stringify(s));
    if ($('logo').files[0]) body.append('logo', $('logo').files[0]);
    if ($('website').value) body.append('website', $('website').value);
    const btn = $('submit');
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
        const res = await fetch('/api/favors/quote', { method: 'POST', body });
        const data = await res.json().catch(() => ({}));
        if (res.ok) return done({ ...s, ...data });
        const target = data.field && showError(data.field, data.error);
        if (target) focusOn(target);
        else formError(data.error || 'Something went wrong sending that. Try again, or message us on Instagram.');
    } catch {
        formError('Could not reach the site. Check your connection and try again.');
    } finally {
        btn.disabled = false;
        btn.textContent = 'Send request';
    }
});
function formError(message) {
    $('form-error').textContent = message;
    $('form-error').hidden = false;
}

function done(q) {
    const jar = JARS[q.jar];
    const day = new Date(q.eventDate + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
    $('done').innerHTML = `
        <span class="eyebrow">Request ${esc(q.id)}</span>
        <h2 class="display">We have your request.</h2>
        <p>We'll check the details and email ${esc(q.email)} to confirm your order and how to pay.</p>
        <dl class="done-list">
            <div><dt>Jars</dt><dd>${q.qty} × ${jar.name} (${jar.size})</dd></div>
            <div><dt>Add-ons</dt><dd>${q.addons.length ? q.addons.map(a => ADDONS[a].name).join(', ') : 'None'}</dd></div>
            <div><dt>Assembly</dt><dd>${q.assembly === 'diy' ? 'DIY kit' : 'Assembled'}</dd></div>
            <div><dt>Event</dt><dd>${esc(q.eventType)} · ${day}</dd></div>
            <div><dt>Quote</dt><dd><b>${money(q.total)}</b></dd></div>
        </dl>
        <a class="btn btn-lg" href="/favors/">Start another request</a>`;
    form.hidden = true;
    $('done').hidden = false;
    $('done').focus();
    scrollTo({ top: 0 });
}

render();
// Going back to this page can restore the choices after the script has run.
addEventListener('pageshow', () => { render(); showLogo(); if (custom.checked) showCustom(); });
