// A customer's uploaded logo, for the owner only. Always a download, never shown inline.
import { ensureFavors, getQuote } from '../../../../../server/favors.js';
export async function onRequestGet({ params, env }) {
    await ensureFavors(env.DB);
    const row = await getQuote(env.DB, params.id);
    const obj = row && row.logo_key && env.MEDIA ? await env.MEDIA.get(row.logo_key) : null;
    if (!obj) return new Response('Not found', { status: 404 });
    const name = `${row.id}-logo.${row.logo_key.split('.').pop()}`;
    return new Response(obj.body, { headers: {
        'content-type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'content-disposition': `attachment; filename="${name}"`,
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
    } });
}
