// The party favors page: a customer builds their favors, sees the price as they go, and sends
// the request to Danny (functions/api/favors/quote.js). public/assets/js/favors.js runs the form.
import { layout } from './layout.mjs';
import { esc } from './content.mjs';
import { JARS, ADDONS, ASSEMBLY, EVENT_TYPES, COLORS, MIN_QTY, MAX_QTY, STEP, LABEL_MAX, money } from '../public/assets/js/favors-pricing.js';

const choice = (type, name, value, body, checked = false, img = '') => `
                        <label class="choice${img ? ' choice-img' : ''}">
                            <input type="${type}" name="${name}" value="${value}"${checked ? ' checked' : ''}>
                            <span class="choice-body">${img}${body}</span>
                        </label>`;

const err = (id, field) => `<em class="error" id="err-${field}" data-for="${id}" hidden></em>`;

const main = `    <main class="favors wrap">
        <header class="favors-head">
            <span class="eyebrow">Party favors</span>
            <h1 class="display">Honey favors for your event.</h1>
            <p>Raw wildflower honey from our Manalapan hives, in gift jars dressed in your colors.</p>
        </header>

        <form class="favors-grid" id="quote-form" novalidate>
            <div class="favors-form">
                <fieldset class="block">
                    <legend><h2>Jar</h2></legend>
                    <div class="choice-grid jars">${Object.entries(JARS).map(([id, j]) => choice('radio', 'jar', id,
                        `<b>${j.name}</b><span>${j.size}</span><i class="price">${money(j.price)} / jar</i>`, id === 'small',
                        `<img src="/assets/img/${j.photo}-640.webp" alt="" width="640" height="800" loading="lazy">`)).join('')}
                    </div>
                </fieldset>

                <fieldset class="block">
                    <legend><h2>How many jars</h2></legend>
                    <div class="qty-row">
                        <div class="stepper">
                            <button type="button" class="step-btn" data-step="-${STEP}" aria-label="${STEP} fewer jars">−</button>
                            <input id="qty" name="qty" type="number" inputmode="numeric" min="${MIN_QTY}" max="${MAX_QTY}" step="${STEP}" value="25" aria-label="Number of jars" aria-describedby="qty-hint">
                            <button type="button" class="step-btn" data-step="${STEP}" aria-label="${STEP} more jars">+</button>
                        </div>
                        <div class="quick" role="group" aria-label="Common amounts">${[25, 50, 100, 150].map(n => `<button type="button" data-qty="${n}" aria-pressed="false">${n}</button>`).join('')}</div>
                    </div>
                    <p class="hint" id="qty-hint">At least ${MIN_QTY} jars.</p>
                    ${err('qty', 'qty')}
                </fieldset>

                <fieldset class="block">
                    <legend><h2>Add-ons <small>per jar</small></h2></legend>
                    <div class="choice-grid addons">${Object.entries(ADDONS).map(([id, a]) => choice('checkbox', 'addon', id,
                        `<b>${a.name}</b><span>${a.detail}</span><i class="price">+${money(a.price)}</i>`, false,
                        `<img src="/assets/img/addons/${id}.webp" alt="" width="400" height="400" loading="lazy">`)).join('')}
                    </div>
                    <div class="label-details" id="label-details" hidden>
                        <label class="field">
                            <span>What should the label say?</span>
                            <input type="text" id="labelText" maxlength="${LABEL_MAX}" placeholder="Meant to Bee · Sarah &amp; Mike · 6.14.27">
                            ${err('labelText', 'labelText')}
                        </label>
                    </div>
                </fieldset>

                <fieldset class="block">
                    <legend><h2>Assembly</h2></legend>
                    <div class="choice-grid two">${Object.entries(ASSEMBLY).map(([id, a]) => choice('radio', 'assembly', id,
                        `<b>${a.name}</b><span>${a.detail}</span><i class="price">${a.price ? `+${money(a.price)} / jar` : 'Included'}</i>`, id === 'assembled')).join('')}
                    </div>
                </fieldset>

                <section class="block" aria-labelledby="h-event">
                    <h2 id="h-event">Your event</h2>
                    <div class="fields two">
                        <label class="field">
                            <span>Event</span>
                            <select id="eventType" required>
                                <option value="">Choose one</option>
                                ${EVENT_TYPES.map(t => `<option>${esc(t)}</option>`).join('')}
                            </select>
                            ${err('eventType', 'eventType')}
                        </label>
                        <label class="field">
                            <span>Date</span>
                            <input type="date" id="eventDate" required>
                            ${err('eventDate', 'eventDate')}
                        </label>
                    </div>
                    <fieldset class="field colors">
                        <legend>Color <small>optional</small></legend>
                        <div class="swatches">${Object.entries(COLORS).map(([name, hex]) => `
                            <label class="swatch"><input type="radio" name="color" value="${name}"><span style="--c:${hex}"></span><em>${name}</em></label>`).join('')}
                            <label class="swatch custom"><input type="radio" name="color" value="custom"><span id="custom-dot"></span><em>Custom</em><input type="color" id="custom-color" value="#e0a526" aria-label="Custom color"></label>
                        </div>
                        ${err('color', 'color')}
                    </fieldset>
                    <div class="fields two">
                        <label class="field upload">
                            <span>Logo or monogram <small>optional</small></span>
                            <input type="file" id="logo" accept=".png,.jpg,.jpeg,.svg,.pdf,image/png,image/jpeg,image/svg+xml,application/pdf">
                            <span class="upload-box"><b id="logo-name">Choose a file</b><small>PNG, JPG, SVG or PDF, up to 10 MB</small></span>
                            ${err('logo', 'logo')}
                        </label>
                        <label class="field">
                            <span>Notes <small>optional</small></span>
                            <textarea id="notes" rows="3" maxlength="2000"></textarea>
                        </label>
                    </div>
                </section>

                <section class="block" aria-labelledby="h-contact">
                    <h2 id="h-contact">Your details</h2>
                    <div class="fields three">
                        <label class="field"><span>Name</span><input type="text" id="name" autocomplete="name" maxlength="100" required>${err('name', 'name')}</label>
                        <label class="field"><span>Email</span><input type="email" id="email" autocomplete="email" maxlength="200" required>${err('email', 'email')}</label>
                        <label class="field"><span>Phone</span><input type="tel" id="phone" autocomplete="tel" inputmode="tel" required>${err('phone', 'phone')}</label>
                    </div>
                    <label class="trap" aria-hidden="true">Website<input type="text" name="website" id="website" tabindex="-1" autocomplete="off"></label>
                </section>
            </div>

            <aside class="summary" id="summary" aria-labelledby="h-summary">
                <div class="summary-card">
                    <h2 id="h-summary">Your quote</h2>
                    <div class="summary-detail" id="summary-detail">
                        <ul class="lines" id="lines"></ul>
                        <dl class="per">
                            <div><dt>Per jar</dt><dd id="per-jar"></dd></div>
                            <div><dt>Jars</dt><dd id="qty-out"></dd></div>
                        </dl>
                    </div>
                    <div class="total-row"><span>Total</span><b id="total"></b></div>
                    <button type="button" class="detail-toggle" id="detail-toggle" aria-expanded="false" aria-controls="summary-detail">Details</button>
                    <button type="submit" class="btn btn-lg submit" id="submit">Send request</button>
                    <p class="form-error" id="form-error" role="alert" hidden></p>
                    <p class="summary-note">We confirm every order by email before you pay.</p>
                </div>
            </aside>
        </form>

        <section class="done" id="done" hidden tabindex="-1"></section>
        <noscript><p class="nojs">This form needs JavaScript. You can also <a href="https://ig.me/m/bogabee_apiaries">message us on Instagram</a> about favors.</p></noscript>
    </main>`;

export const favorsPage = () => layout({
    title: 'Party Favors | Bogabee Apiaries',
    description: 'Honey party favors for weddings, showers and events: jars of raw New Jersey wildflower honey with dippers, ribbons and custom labels. Price them as you build.',
    path: '/favors/', active: 'favors', image: '/assets/img/product_stocking_stuffer.webp',
    head: `<link rel="stylesheet" href="/assets/css/favors.css">
    <script type="module" src="/assets/js/favors.js"></script>`,
    body: main,
});
