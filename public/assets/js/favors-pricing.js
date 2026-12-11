// Party favor pricing and rules, shared by the /favors/ page, the quote API (server/favors.js)
// and the owner hub. All amounts are in cents. The server recomputes every total from this
// table; what the browser shows is only a preview.

export const JARS = {
    mini: { name: 'Mini jar', size: '2 oz', price: 300, photo: 'product_stocking_stuffer' },
    small: { name: 'Small jar', size: '4 oz', price: 500, photo: 'product8oz' },
    classic: { name: 'Classic jar', size: '8 oz', price: 800, photo: 'product16oz' },
};
export const ADDONS = {
    dipper: { name: 'Honey dipper', detail: 'Wooden dipper tied to the jar', price: 150 },
    charm: { name: 'Charm', detail: 'Decorative charm on the jar', price: 100 },
    ribbon: { name: 'Ribbon', detail: 'Satin bow in your color', price: 75 },
    twine: { name: 'Twine', detail: 'Natural jute wrap', price: 50 },
    label: { name: 'Custom label', detail: 'Your names, date or message', price: 100 },
};
export const ASSEMBLY = {
    assembled: { name: 'Assembled', detail: 'Every favor tied and ready to set out', price: 100 },
    diy: { name: 'DIY kit', detail: 'Jars and supplies packed loose', price: 0 },
};
export const EVENT_TYPES = ['Wedding', 'Baby shower', 'Bridal shower', 'Birthday party', 'Corporate event', 'Holiday party', 'Other'];
export const COLORS = { Gold: '#e0a526', Blush: '#f3c9d4', Sage: '#a9bf9a', Navy: '#1f3556', White: '#ffffff', Lavender: '#c9b8e6', Burgundy: '#7a1f33' };

export const MIN_QTY = 10;
export const MAX_QTY = 2000;
export const STEP = 5;
// Notice needed before the event, in days.
export const LEAD_DAYS = 14;
export const LABEL_MAX = 60;

/** per jar = jar + each add-on + assembly; total = per jar × quantity. */
export function price({ jar, qty, addons, assembly }) {
    const lines = [{ label: `${JARS[jar].name} (${JARS[jar].size})`, each: JARS[jar].price }];
    for (const id of addons) lines.push({ label: ADDONS[id].name, each: ADDONS[id].price });
    lines.push({ label: ASSEMBLY[assembly].name, each: ASSEMBLY[assembly].price });
    const perJar = lines.reduce((s, l) => s + l.each, 0);
    return { lines, perJar, total: perJar * qty };
}

/** "$1,025" or "$236.25". */
export const money = cents => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** The first day an event can be, as YYYY-MM-DD, counted from `today` (YYYY-MM-DD). */
export function earliestDate(today) {
    const d = new Date(today + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + LEAD_DAYS);
    return d.toISOString().slice(0, 10);
}
