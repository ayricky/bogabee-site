import { test } from 'node:test';
import assert from 'node:assert/strict';
import { price, money, earliestDate } from '../public/assets/js/favors-pricing.js';
import { readQuote, readLogo, describe, subject, FieldError } from '../server/favors.js';

const TODAY = '2026-12-04';
const good = {
    jar: 'small', qty: 25, addons: [], assembly: 'assembled', labelText: '', eventType: 'Wedding', eventDate: '2027-06-12',
    color: 'Sage', notes: '', name: 'Sam Rivera', email: 'Sam@Example.com', phone: '1 (732) 555-0142',
};
const fieldOf = (input, today = TODAY) => {
    try { readQuote({ ...good, ...input }, today); } catch (err) { assert.ok(err instanceof FieldError, err); return err.field; }
    return null;
};

test('prices match the spec examples', () => {
    assert.equal(price({ jar: 'small', qty: 25, addons: [], assembly: 'assembled' }).total, 15000);
    assert.equal(price({ jar: 'classic', qty: 100, addons: ['dipper', 'ribbon'], assembly: 'diy' }).total, 102500);
    assert.equal(price({ jar: 'mini', qty: 35, addons: ['dipper', 'ribbon', 'twine'], assembly: 'assembled' }).total, 23625);
    assert.equal(money(102500), '$1,025');
    assert.equal(money(23625), '$236.25');
});

test('a good request is cleaned and priced by the server', () => {
    const q = readQuote({ ...good, total: 1, perJar: 1, addons: ['label', 'dipper', 'dipper'], labelText: '  Sam & Alex  ' }, TODAY);
    assert.deepEqual(q.addons, ['dipper', 'label']);
    assert.equal(q.perJar, 500 + 150 + 100 + 100);
    assert.equal(q.total, 850 * 25);
    assert.equal(q.labelText, 'Sam & Alex');
    assert.equal(q.email, 'sam@example.com');
    assert.equal(q.phone, '7325550142');
});

test('every rule names the field it belongs to', () => {
    assert.equal(fieldOf({ jar: 'huge' }), 'jar');
    assert.equal(fieldOf({ qty: 9 }), 'qty');
    assert.equal(fieldOf({ qty: 12.5 }), 'qty');
    assert.equal(fieldOf({ qty: '25' }), null);
    assert.equal(fieldOf({ qty: 2001 }), 'qty');
    assert.equal(fieldOf({ addons: ['gold-leaf'] }), 'addons');
    assert.equal(fieldOf({ assembly: 'robot' }), 'assembly');
    assert.equal(fieldOf({ addons: ['label'], labelText: '   ' }), 'labelText');
    assert.equal(fieldOf({ addons: ['label'], labelText: 'x'.repeat(61) }), 'labelText');
    assert.equal(fieldOf({ eventType: 'Rave' }), 'eventType');
    assert.equal(fieldOf({ eventDate: '2027-02-30x' }), 'eventDate');
    assert.equal(fieldOf({ eventDate: '2026-12-17' }), 'eventDate');
    assert.equal(fieldOf({ eventDate: earliestDate(TODAY) }), null);
    assert.equal(fieldOf({ color: 'url(x)' }), 'color');
    assert.equal(fieldOf({ color: '#A1b2C3' }), null);
    assert.equal(fieldOf({ name: 'S' }), 'name');
    assert.equal(fieldOf({ email: 'sam@' }), 'email');
    assert.equal(fieldOf({ phone: '555-0142' }), 'phone');
});

test('label text only counts with the custom label add-on', () => {
    assert.equal(readQuote({ ...good, labelText: 'unused' }, TODAY).labelText, '');
});

test('logos are checked by their bytes', async () => {
    const file = (bytes, type) => new File([bytes], 'logo', { type });
    assert.equal((await readLogo(file(Buffer.from('89504e470d0a1a0a', 'hex'), 'image/png'))).ext, 'png');
    assert.equal((await readLogo(file('%PDF-1.7', 'application/pdf'))).ext, 'pdf');
    assert.equal((await readLogo(file('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml'))).ext, 'svg');
    const illustrator = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator 28.0.0 -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [\n\t<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">\n]>\n<svg version="1.1" xmlns="http://www.w3.org/2000/svg"/>';
    assert.equal((await readLogo(file(illustrator, 'image/svg+xml'))).ext, 'svg');
    await assert.rejects(readLogo(file('<html>', 'image/png')), FieldError);
    await assert.rejects(readLogo(file('GIF89a', 'image/gif')), FieldError);
});

test('the owner email lists every choice', () => {
    const q = { ...readQuote({ ...good, addons: ['label'], labelText: 'Sam & Alex', notes: 'Line one\nLine two' }, TODAY), id: 'Q-TEST', logo: false };
    const text = describe(q);
    assert.match(text, /25 × Small jar \(4 oz\)/);
    assert.match(text, /Label: "Sam & Alex"/);
    assert.match(text, /Event: Wedding, Saturday, June 12, 2027/);
    assert.match(text, /\(732\) 555-0142/);
    assert.doesNotMatch(text, /null|undefined/);
});

test('the owner email subject reads naturally', () => {
    const q = { ...readQuote(good, TODAY), id: 'Q-TEST' };
    assert.equal(subject(q), 'Party favors: 25 jars for a wedding on Jun 12 (Q-TEST)');
    assert.equal(subject({ ...q, eventType: 'Other' }), 'Party favors: 25 jars for an event on Jun 12 (Q-TEST)');
});
