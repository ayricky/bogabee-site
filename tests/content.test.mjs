import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postMain } from '../src/content.mjs';
import { njToday, slugify } from '../server/store.js';

test('a photo description saved by the sanitizer is escaped once on the page', () => {
    const post = { slug: 'x', status: 'published', date: '2026-12-11', title: 'X', body: '<p><img src="/assets/img/danny.webp" alt="Bees &amp; &quot;comb&quot;"></p>' };
    const html = postMain(post, [post]);
    assert.match(html, /alt="Bees &amp; &quot;comb&quot;"/);
    assert.doesNotMatch(html, /&amp;amp;|&amp;quot;/);
});

test('only the site\'s own photos are swapped for their WebP copies', () => {
    const img = src => /<img[^>]*>/.exec(postMain({ slug: 'x', status: 'published', date: '2026-12-11', title: 'X', body: `<p><img src="${src}" alt=""></p>` }, []))[0];
    assert.match(img('https://example.com/pics/sunflower.jpg'), /src="https:\/\/example\.com\/pics\/sunflower\.jpg"/);
    assert.match(img('/assets/img/sunflower-640.webp'), /srcset=/);
    assert.match(img('https://www.bogabeeapiaries.com/assets/img/sunflower.webp'), /srcset=/);
});

test('posts are dated in New Jersey, not UTC', () => {
    assert.equal(njToday(new Date('2026-12-12T02:30:00Z')), '2026-12-11');
    assert.equal(njToday(new Date('2026-07-04T03:59:00Z')), '2026-07-03');
    assert.equal(njToday(new Date('2026-07-04T04:00:00Z')), '2026-07-04');
});

test('a long title cut at a word break leaves no hyphen, so the address stays the same when saved again', () => {
    const slug = slugify('How we get the hives ready for winter in Manalapan township this year');
    assert.equal(slug, 'how-we-get-the-hives-ready-for-winter-in-manalapan-township');
    assert.equal(slugify(slug), slug);
});
