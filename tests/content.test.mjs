import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postMain } from '../src/content.mjs';
import { njToday } from '../server/store.js';

test('a photo description saved by the sanitizer is escaped once on the page', () => {
    const post = { slug: 'x', status: 'published', date: '2026-12-11', title: 'X', body: '<p><img src="/assets/img/danny.webp" alt="Bees &amp; &quot;comb&quot;"></p>' };
    const html = postMain(post, [post]);
    assert.match(html, /alt="Bees &amp; &quot;comb&quot;"/);
    assert.doesNotMatch(html, /&amp;amp;|&amp;quot;/);
});

test('posts are dated in New Jersey, not UTC', () => {
    assert.equal(njToday(new Date('2026-12-12T02:30:00Z')), '2026-12-11');
    assert.equal(njToday(new Date('2026-07-04T03:59:00Z')), '2026-07-03');
    assert.equal(njToday(new Date('2026-07-04T04:00:00Z')), '2026-07-04');
});
