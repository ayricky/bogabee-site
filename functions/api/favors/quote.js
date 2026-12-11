// POST /api/favors/quote: a party favor request from /favors/. The form sends its choices as
// JSON in a `quote` field, with an optional `logo` file. The price is worked out here.
import { json } from '../../../server/http.js';
import { ensureFavors, readQuote, readLogo, insertQuote, newId, senderHash, tooMany, notifyOwner, FieldError } from '../../../server/favors.js';
import { njToday } from '../../../server/store.js';

// The page checks the event date against the customer's own calendar day. Measure from the day
// before New Jersey's, so a customer a time zone or two west isn't told their date is too soon.
function graceDay() {
    const d = new Date(njToday() + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

const CLOSED = 'Requests can\'t be sent from the site right now. Message us on Instagram instead.';

export async function onRequestPost({ request, env, waitUntil }) {
    const origin = new URL(request.url).origin;
    if (request.headers.get('origin') !== origin) return json({ error: 'Send your request from the favors page.' }, 403);
    if (!env.DB) return json({ error: CLOSED, code: 'closed' }, 503);
    const form = await request.formData().catch(() => null);
    if (!form) return json({ error: 'That request was empty.' }, 400);
    let input;
    try { input = JSON.parse(String(form.get('quote') || '')); } catch { input = null; }
    if (!input || typeof input !== 'object') return json({ error: 'That request was empty.' }, 400);
    // A field people never see: only bots fill it in. They get an answer like a real one and nothing is saved.
    if (form.get('website')) {
        let q = null;
        try { q = readQuote(input, graceDay()); } catch {}
        return json({ id: newId(), total: q?.total ?? 0, perJar: q?.perJar ?? 0 }, 201);
    }

    try {
        const quote = readQuote(input, graceDay());
        const file = form.get('logo');
        const logo = file && typeof file !== 'string' && file.size ? await readLogo(file) : null;
        if (logo && !env.MEDIA) throw new FieldError('logo', 'Logos can\'t be uploaded right now. Send the request without it and we\'ll ask for it by email.');

        await ensureFavors(env.DB);
        const sender = await senderHash(request.headers.get('cf-connecting-ip') || '', env.ACCESS_AUD || 'bogabee');
        if (await tooMany(env.DB, sender)) return json({ error: 'You\'ve sent a lot of requests in the last hour. Try again later, or message us on Instagram.' }, 429);

        let logoKey = '';
        if (logo) {
            logoKey = `favors/${crypto.randomUUID()}.${logo.ext}`;
            await env.MEDIA.put(logoKey, logo.bytes, { httpMetadata: { contentType: file.type }, customMetadata: { name: String(file.name || '').slice(0, 120) } });
        }
        const saved = await insertQuote(env.DB, quote, { logoKey, logoName: logo ? String(file.name || '') : '', sender });
        waitUntil(notifyOwner(env, saved, origin).catch(err => console.error('favors: owner email failed', err)));
        return json({ id: saved.id, total: saved.total, perJar: saved.perJar }, 201);
    } catch (err) {
        if (err instanceof FieldError) return json({ error: err.message, field: err.field }, 400);
        console.error(err);
        return json({ error: 'Something went wrong sending that. Try again, or message us on Instagram.' }, 500);
    }
}
