import { json } from '../../../../server/http.js';
import { ensureFavors, listQuotes } from '../../../../server/favors.js';
export async function onRequestGet({ env }) {
    await ensureFavors(env.DB);
    return json({ quotes: await listQuotes(env.DB) });
}
