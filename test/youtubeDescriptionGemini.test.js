// ==================================================================
// Gemini reading a YouTube description (node:test). Pure - global.fetch
// is mocked per URL, nothing here touches the network or the DB.
//
// WHAT THIS FILE DEFENDS: a name only reaches the member's credit list
// when the description itself writes it, the writer columns keep the
// narrow label rules first, and a Gemini failure falls back to those
// rules instead of breaking the work-link step.
// Run: npm test
// ==================================================================
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.GEMINI_API_KEY = 'test-key';
process.env.MUSIC_CREDITS_ENABLED = 'true';
process.env.YOUTUBE_API_KEY = '';

const { fetchYoutubeCredits } = await import('../src/modules/work/services/musicCredits.service.js');

const VIDEO_URL = 'https://www.youtube.com/watch?v=jbKv8n7Kg6I';
const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

function json(status, body) {
  return { ok: status >= 200 && status < 300, status, async json() { return body; } };
}

function musicPage(description) {
  return {
    contents: {
      musicResponsiveHeaderRenderer: {
        title: { runs: [{ text: 'Saanson Ko' }] },
        straplineTextOne: { runs: [{ text: 'Sony Music India' }] },
        subtitle: { runs: [{ text: '12M views • Mar 3, 2014' }] },
      },
      musicDescriptionShelfRenderer: { description: { runs: [{ text: description }] } },
    },
  };
}

function geminiAnswer(fields) {
  return { candidates: [{ content: { parts: [{ text: typeof fields === 'string' ? fields : JSON.stringify(fields) }] } }] };
}

// The credits service answers with the music page; Gemini answers with `gemini` (a status-200 body,
// or a number for a failed call).
function mockFetch(description, gemini) {
  global.fetch = async (url) => {
    const target = String(url);
    if (target.includes('generativelanguage.googleapis.com')) {
      return typeof gemini === 'number' ? json(gemini, {}) : json(200, gemini);
    }
    if (target.includes('/youtube/raw')) return json(200, musicPage(description));
    return json(404, {});
  };
}

// The real description of jbKv8n7Kg6I.
const SAANSON_KO = [
  "The Hottest Bollywood Debutant - Mannara - is here to take your breath away! Check her out in the sizzling video of the love song 'Saanson Ko' from the Bollywood flick Zid. Arijit Singh's magical voice, Shakeel Azmi's soulful lyrics and Sharib Toshi's haunting melody make this one of the most romantic love song ever.",
  '',
  'Song Name - Saanson Ko',
  'Movie - Zid',
  'Singer - ArijitSingh',
  'Lyrics - Shakeel Azmi',
  'Music Composer - Sharib - Toshi',
  'Director - Vivek Agnihotri',
  'Studio - Benaras Mediaworks',
  'Producer - Anubhav Sinha',
  'Music Label - Sony Music Entertainment India Pvt. Ltd.',
  '',
  '© 2014 Sony Music Entertainment India Pvt. Ltd.',
  'Facebook: https://www.facebook.com/SonyMusicIndia',
].join('\n');

const SAANSON_KO_ANSWER = {
  songName: 'Saanson Ko',
  filmOrAlbum: 'Zid',
  singers: ['ArijitSingh'],
  composers: ['Sharib - Toshi'],
  lyricists: ['Shakeel Azmi'],
  producers: ['Anubhav Sinha'],
  others: ['Vivek Agnihotri', 'Benaras Mediaworks', 'Sony Music Entertainment India Pvt. Ltd.'],
};

test("Gemini's reading becomes the credit list, with no promo text in it", async () => {
  mockFetch(SAANSON_KO, geminiAnswer(SAANSON_KO_ANSWER));
  const credits = await fetchYoutubeCredits(VIDEO_URL);

  assert.deepEqual(credits.artists, ['ArijitSingh']);
  assert.deepEqual(credits.composers, ['Sharib - Toshi']);
  assert.deepEqual(credits.lyricists, ['Shakeel Azmi']);
  assert.equal(credits.filmOrAlbum, 'Zid');
  for (const name of ['Shakeel Azmi', 'Vivek Agnihotri', 'Benaras Mediaworks', 'Sony Music Entertainment India Pvt. Ltd.']) {
    assert.ok(credits.allCredits.includes(name), `${name} is credited`);
  }
  assert.equal(credits.allCredits.some((name) => /[!?]|breath away|Saanson Ko|^Zid$/.test(name)), false);
});

test('a name the description does not write is dropped', async () => {
  mockFetch(
    SAANSON_KO,
    geminiAnswer({
      ...SAANSON_KO_ANSWER,
      composers: ['Sharib - Toshi', 'Pritam'],
      others: ['Vivek Agnihotri', 'is here to take your breath away! Check her out'],
    }),
  );
  const credits = await fetchYoutubeCredits(VIDEO_URL);

  assert.equal(credits.allCredits.includes('Pritam'), false, 'Gemini may not add a name from what it knows');
  assert.equal(credits.allCredits.some((name) => /breath away/.test(name)), false, 'nor copy out a sentence');
  assert.deepEqual(credits.composers, ['Sharib - Toshi']);
});

test('the writer columns keep the label rules when they found someone', async () => {
  // "Written by" is a film's screenwriter as often as a lyricist, so the register must not take
  // Gemini's word over an explicit "Music:" label.
  const description = ['Singers: Arijit Singh', 'Music: Sachin-Jigar', 'Written by: Niren Bhatt'].join('\n');
  mockFetch(
    description,
    geminiAnswer({ singers: ['Arijit Singh'], composers: ['Niren Bhatt'], lyricists: ['Niren Bhatt'], producers: [], others: [] }),
  );
  const credits = await fetchYoutubeCredits(VIDEO_URL);

  assert.deepEqual(credits.composers, ['Sachin-Jigar']);
  assert.ok(credits.allCredits.includes('Niren Bhatt'), 'still matchable');
});

test('a format the label rules cannot read is still read through Gemini', async () => {
  const description = ['Vocals ~ Neha Kakkar', '♪ Composed by Tanishk Bagchi', 'Lyrics ~ Kumaar'].join('\n');
  mockFetch(
    description,
    geminiAnswer({ singers: ['Neha Kakkar'], composers: ['Tanishk Bagchi'], lyricists: ['Kumaar'], producers: [], others: [] }),
  );
  const credits = await fetchYoutubeCredits(VIDEO_URL);

  assert.deepEqual(credits.artists, ['Neha Kakkar']);
  assert.deepEqual(credits.composers, ['Tanishk Bagchi']);
  assert.deepEqual(credits.lyricists, ['Kumaar']);
});

for (const [label, gemini] of [
  ['an error status', 500],
  ['a reply that is not JSON', geminiAnswer('not json at all')],
  ['a reply with no credit in the description', geminiAnswer({ singers: ['Pritam'], composers: [], lyricists: [], producers: [], others: [] })],
]) {
  test(`Gemini giving ${label} falls back to the label rules`, async () => {
    mockFetch(SAANSON_KO, gemini);
    const credits = await fetchYoutubeCredits(VIDEO_URL);

    assert.deepEqual(credits.lyricists, ['Shakeel Azmi']);
    assert.ok(credits.allCredits.includes('ArijitSingh'));
    assert.equal(credits.allCredits.includes('Pritam'), false);
    assert.equal(credits.allCredits.some((name) => /breath away/.test(name)), false);
  });
}
