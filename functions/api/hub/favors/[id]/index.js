import { json, fail } from '../../../../../server/http.js';
import { ensureFavors, setStatus, STATUSES } from '../../../../../server/favors.js';
export async function onRequestPut({ request, params, env, data }) {
    const input = await request.json().catch(() => null);
    if (!input || !STATUSES.includes(input.status)) return fail('Pick a status for that request.');
    await ensureFavors(env.DB);
    const quote = await setStatus(env.DB, params.id, input.status, data.email);
    return quote ? json({ quote }) : fail('That request no longer exists.', 404);
}
