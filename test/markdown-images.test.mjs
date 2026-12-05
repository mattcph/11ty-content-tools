import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownImages } from '../src/core/content.mjs';

test('the images in a Markdown text are counted, in each of the ways one can be written, and links are not images', () => {
  assert.equal(markdownImages('No images, only [a link](/about/) and [another](https://example.org/).'), 0);
  assert.equal(markdownImages('One ![alt](/a.png) here.'), 1);
  assert.equal(markdownImages('![one](a.png) and ![two][ref] and <IMG src="x.png">'), 3);
  assert.equal(markdownImages('An exclamation! [not an image](/x/)'), 0);
  assert.equal(markdownImages(''), 0);
});
