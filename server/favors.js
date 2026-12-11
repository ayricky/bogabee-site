// Party favor requests: customers send them from /favors/, Danny answers them in the hub.
// Every choice is checked here and the price is recomputed from the shared table, so nothing
// the browser sends can change what a request costs.
import { JARS, ADDONS, ASSEMBLY, EVENT_TYPES, COLORS, MIN_QTY, MAX_QTY, LABEL_MAX, price, money, earliestDate } from '../public/assets/js/favors-pricing.js';
import { plain } from './sanitize.js';

const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS favor_quotes (
    id TEXT PRIMARY KEY,            -- "Q-7K2M9P", shown to the customer
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('new', 'approved', 'paid', 'declined')),
    jar TEXT NOT NULL,
    qty INTEGER NOT NULL,
    addons TEXT NOT NULL,           -- JSON array, e.g. ["dipper","label"]
    assembly TEXT NOT NULL,
    label_text TEXT NOT NULL DEFAULT '',
    logo_key TEXT NOT NULL DEFAULT '', -- R2 key under favors/, never served on the public site
    logo_name TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    event_date TEXT NOT NULL,       -- YYYY-MM-DD
    color TEXT NOT NULL DEFAULT '', -- a color name or #hex
    notes TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,            -- 10 digits
    per_jar INTEGER NOT NULL,       -- cents
    total INTEGER NOT NULL,         -- cents
    sender TEXT NOT NULL DEFAULT '', -- a hash of the sender's IP, for the hourly limit
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL DEFAULT ''
)`,
    `CREATE INDEX IF NOT EXISTS favor_quotes_sender ON favor_quotes (sender, created_at)`,
];
let ready = false;
export async function ensureFavors(db) {
    if (ready) return;
    await db.batch(SCHEMA.map(sql => db.prepare(sql)));
    ready = true;
}

export const STATUSES = ['new', 'approved', 'paid', 'declined'];
// Requests one sender can make in an hour.
export const HOURLY_LIMIT = 5;
const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'application/pdf': 'pdf' };
export const LOGO_MAX = 10 * 1024 * 1024;

/** A problem with one field, shown under it on the form. */
export class FieldError extends Error {
    constructor(field, message) { super(message); this.field = field; }
}

/**
 * Checks a request from the form and prices it. `today` is YYYY-MM-DD. Returns the row to
 * store (without id, logo or bookkeeping), or throws a FieldError for the first problem.
 */
export function readQuote(input, today) {
    const s = v => (typeof v === 'string' ? v : '');
    const jar = s(input.jar);
    if (!JARS[jar]) throw new FieldError('jar', 'Choose a jar.');
    const qty = Number(input.qty);
    if (!Number.isInteger(qty) || qty < MIN_QTY) throw new FieldError('qty', `The smallest order is ${MIN_QTY} jars.`);
    if (qty > MAX_QTY) throw new FieldError('qty', `For more than ${MAX_QTY.toLocaleString('en-US')} jars, message us on Instagram.`);
    const addons = Array.isArray(input.addons) ? [...new Set(input.addons)] : [];
    if (!addons.every(a => typeof a === 'string' && ADDONS[a])) throw new FieldError('addons', 'Pick add-ons from the list.');
    addons.sort((a, b) => Object.keys(ADDONS).indexOf(a) - Object.keys(ADDONS).indexOf(b));
    const assembly = s(input.assembly);
    if (!ASSEMBLY[assembly]) throw new FieldError('assembly', 'Choose assembled or a DIY kit.');
    const labelText = addons.includes('label') ? plain(input.labelText, LABEL_MAX) : '';
    if (addons.includes('label') && !labelText) throw new FieldError('labelText', 'Write what the label should say.');
    if (s(input.labelText).trim().length > LABEL_MAX) throw new FieldError('labelText', `Keep the label to ${LABEL_MAX} characters.`);
    const eventType = s(input.eventType);
    if (!EVENT_TYPES.includes(eventType)) throw new FieldError('eventType', 'Choose the event type.');
    const eventDate = s(input.eventDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || Number.isNaN(Date.parse(eventDate + 'T00:00:00Z'))) throw new FieldError('eventDate', 'Pick the event date.');
    if (eventDate < earliestDate(today)) throw new FieldError('eventDate', 'Pick a date at least two weeks out. For sooner, message us on Instagram.');
    const color = s(input.color);
    if (color && !COLORS[color] && !/^#[0-9a-f]{6}$/i.test(color)) throw new FieldError('color', 'Pick a color from the list.');
    const name = plain(input.name, 100);
    if (name.length < 2) throw new FieldError('name', 'Enter your name.');
    const email = s(input.email).trim().toLowerCase();
    if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FieldError('email', 'Enter your email.');
    const phone = s(input.phone).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (phone.length !== 10) throw new FieldError('phone', 'Enter a 10-digit phone number.');
    const p = price({ jar, qty, addons, assembly });
    return {
        jar, qty, addons, assembly, labelText, eventType, eventDate, color: color.toLowerCase().startsWith('#') ? color.toLowerCase() : color,
        notes: s(input.notes).replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000), name, email, phone, perJar: p.perJar, total: p.total,
    };
}

/** Checks an uploaded logo by its bytes, not its label. Returns its extension, or throws. */
export async function readLogo(file) {
    if (file.size > LOGO_MAX) throw new FieldError('logo', 'That file is over 10 MB. Try a smaller one.');
    const ext = LOGO_TYPES[file.type];
    const bytes = new Uint8Array(await file.arrayBuffer());
    const is = (...b) => b.every((v, i) => bytes[i] === v);
    const text = () => new TextDecoder().decode(bytes.slice(0, 2048)).trimStart();
    const ok = { png: () => is(0x89, 0x50, 0x4e, 0x47), jpg: () => is(0xff, 0xd8, 0xff), pdf: () => is(0x25, 0x50, 0x44, 0x46), svg: () => /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>\s*)?<svg[\s>]/i.test(text()) }[ext];
    if (!ok || !ok()) throw new FieldError('logo', 'Use a PNG, JPG, SVG or PDF file.');
    return { ext, bytes };
}

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const newId = () => 'Q-' + [...crypto.getRandomValues(new Uint8Array(6))].map(b => ALPHABET[b % ALPHABET.length]).join('');

/** A one-way hash of the sender's IP, so the hourly limit works without storing addresses. */
export async function senderHash(ip, salt) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${ip}`));
    return [...new Uint8Array(digest).slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function tooMany(db, sender, now = Date.now()) {
    const r = await db.prepare('SELECT COUNT(*) AS n FROM favor_quotes WHERE sender = ? AND created_at > ?').bind(sender, now - 3600e3).first();
    return r.n >= HOURLY_LIMIT;
}

export async function insertQuote(db, q, { logoKey = '', logoName = '', sender = '' } = {}) {
    const now = Date.now();
    for (let tries = 0; ; tries++) {
        const id = newId();
        try {
            await db.prepare(`INSERT INTO favor_quotes (id, created_at, status, jar, qty, addons, assembly, label_text, logo_key, logo_name, event_type, event_date, color, notes, name, email, phone, per_jar, total, sender, updated_at)
                VALUES (?1, ?2, 'new', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?2)`)
                .bind(id, now, q.jar, q.qty, JSON.stringify(q.addons), q.assembly, q.labelText, logoKey, logoName.slice(0, 120), q.eventType, q.eventDate, q.color, q.notes, q.name, q.email, q.phone, q.perJar, q.total, sender).run();
            return { id, created: now, status: 'new', ...q, logo: Boolean(logoKey), logoName };
        } catch (err) {
            if (tries < 3 && /UNIQUE|PRIMARY KEY/i.test(String(err && err.message))) continue;
            throw err;
        }
    }
}

const fromRow = r => r && ({
    id: r.id, created: r.created_at, status: r.status, jar: r.jar, qty: r.qty, addons: JSON.parse(r.addons), assembly: r.assembly,
    labelText: r.label_text, logo: Boolean(r.logo_key), logoName: r.logo_name, eventType: r.event_type, eventDate: r.event_date,
    color: r.color, notes: r.notes, name: r.name, email: r.email, phone: r.phone, perJar: r.per_jar, total: r.total,
    updated: r.updated_at, updatedBy: r.updated_by,
});

export async function listQuotes(db) {
    const { results } = await db.prepare('SELECT * FROM favor_quotes ORDER BY created_at DESC').all();
    return results.map(fromRow);
}

export async function getQuote(db, id) {
    return db.prepare('SELECT * FROM favor_quotes WHERE id = ?').bind(String(id)).first();
}

/** Danny moves a request along: approved, paid, declined, or back to new. */
export async function setStatus(db, id, status, email) {
    if (!STATUSES.includes(status)) return null;
    const r = await db.prepare('UPDATE favor_quotes SET status = ?2, updated_at = ?3, updated_by = ?4 WHERE id = ?1').bind(String(id), status, Date.now(), email).run();
    return r.meta.changes ? fromRow(await getQuote(db, id)) : null;
}

/** One line per choice, for the owner's email. */
export function describe(q) {
    const jar = JARS[q.jar];
    const day = new Date(q.eventDate + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    return [
        `${q.qty} × ${jar.name} (${jar.size})`,
        `Add-ons: ${q.addons.length ? q.addons.map(a => ADDONS[a].name).join(', ') : 'none'}`,
        `Assembly: ${ASSEMBLY[q.assembly].name}`,
        q.labelText ? `Label: "${q.labelText}"` : null,
        q.logo ? `Logo: ${q.logoName || 'attached'}` : null,
        q.color ? `Color: ${q.color}` : null,
        `Event: ${q.eventType}, ${day}`,
        `Total: ${money(q.total)} (${money(q.perJar)} a jar)`,
        q.notes ? `Notes: ${q.notes}` : null,
        '',
        q.name,
        q.email,
        `(${q.phone.slice(0, 3)}) ${q.phone.slice(3, 6)}-${q.phone.slice(6)}`,
    ].filter(l => l !== null).join('\n');
}

/** "Party favors: 30 jars for a wedding on Feb 2 (Q-F62NNH)". */
export function subject(q) {
    const day = new Date(q.eventDate + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const event = q.eventType === 'Other' ? 'an event' : `a ${q.eventType.toLowerCase()}`;
    return `Party favors: ${q.qty} jars for ${event} on ${day} (${q.id})`;
}

/**
 * Emails the owner about a new request through Resend, when the site has a key and an address
 * to send to (RESEND_API_KEY, FAVORS_NOTIFY_TO). Replies go straight to the customer.
 */
export async function notifyOwner(env, q, origin) {
    if (!env.RESEND_API_KEY || !env.FAVORS_NOTIFY_TO) return false;
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
            from: env.FAVORS_FROM || 'Bogabee Apiaries <updates@ayrsoftware.com>',
            to: env.FAVORS_NOTIFY_TO.split(',').map(s => s.trim()).filter(Boolean),
            reply_to: q.email,
            subject: subject(q),
            text: `${describe(q)}\n\nOpen it in the hub: ${origin}/hub/favors/#${q.id}\nReply to this email to write to ${q.name}.\n`,
        }),
    });
    if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return true;
}
