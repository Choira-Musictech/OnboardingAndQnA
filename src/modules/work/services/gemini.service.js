// ==================================================================
// Gemini, used strictly as a *parser* for YouTube video titles and
// descriptions (parseVideoDescription, near the end of this file).
//
// A YouTube title carries the song, the film/album and the credits all
// mashed into one string - "Kesariya - Brahmastra | Arijit Singh |
// Pritam | Amitabh B" - and no API splits that. Gemini does, reliably.
//
// TWO RULES, both deliberate:
//
// 1. It is sent TEXT, never the video. Passing the YouTube URL as
//    fileData makes Gemini ingest the video: ~13s and up to 100k tokens.
//    Passing just the oEmbed title + channel costs ~2.8s and ~150 tokens
//    and produces the same split.
// 2. It is asked only to SPLIT the string it was given, never what it
//    knows about the song. IPRS is a rights society - an invented
//    composer or publisher in the register is worse than an empty field.
//    That's why the prompt forbids outside knowledge and why
//    Author_Composer/Author_Lyricist/Publisher are not asked for at all.
//
// Optional by design: with GEMINI_API_KEY blank this returns null and the
// caller falls back to the raw oEmbed title. The chat step must never
// break because Gemini is unavailable.
// ==================================================================
import { env } from '../../../config/env.js';
import { logger } from '../../../utils/logger.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const PROMPT = [
  'You are given ONLY a YouTube video title and channel name.',
  'Split them into the fields below.',
  'Copy text that is present in the input; use null when a field is not present.',
  'Never add knowledge from outside the input - do not recall the song, guess a release year,',
  'or name people the input does not name.',
  'Set isMusicVideo to false when the input is not a song (a lecture, vlog, trailer, podcast).',
  'Return JSON: {"isMusicVideo": boolean, "songName": string|null,',
  '"artists": string[], "filmOrAlbum": string|null}',
].join(' ');

export function isGeminiConfigured() {
  return Boolean(env.GEMINI_API_KEY);
}

// Returns { isMusicVideo, songName, artists[], filmOrAlbum } or null when Gemini is
// unconfigured or the call fails - never throws, the caller degrades instead.
export async function parseVideoTitle({ title, channelName }) {
  if (!isGeminiConfigured()) return null;

  const body = {
    contents: [{ parts: [{ text: `${PROMPT}\n\nTITLE: ${title}\nCHANNEL: ${channelName ?? ''}` }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
  };

  try {
    const response = await fetch(
      `${API_BASE}/${env.GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(env.GEMINI_REQUEST_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      logger.warn({ status: response.status }, 'Gemini title parse failed, falling back to the raw title');
      return null;
    }

    const payload = await response.json();
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;

    const parsed = JSON.parse(text);
    return {
      isMusicVideo: parsed.isMusicVideo !== false,
      songName: nonEmpty(parsed.songName),
      artists: Array.isArray(parsed.artists) ? parsed.artists.map(nonEmpty).filter(Boolean) : [],
      filmOrAlbum: nonEmpty(parsed.filmOrAlbum),
    };
  } catch (err) {
    logger.warn({ err }, 'Gemini title parse errored, falling back to the raw title');
    return null;
  }
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

// --- Video description -------------------------------------------------------

// A label writes its credit block however it likes ("Singer - X", "♪ Vocals: X", "Music Composer ~ X"),
// next to promo sentences, links and hashtags. Gemini reads the meaning instead of one format. The
// same two rules as the title apply: text only, and only what the description itself says.
const DESCRIPTION_PROMPT = [
  'You are given ONLY the description of a YouTube music video.',
  'List the people and companies the description credits for this song or video:',
  'singers, music composers, lyricists, producers, and others such as the director, studio or music label.',
  'Ignore promotional sentences, hashtags, links, social media handles and copyright lines.',
  'Copy every name exactly as written in the description. Never add knowledge from outside the input.',
  'Put a name in composers only when the description labels it as music or composer,',
  'and in lyricists only when it is labelled as lyrics or lyricist.',
  'A name labelled only "Written by" goes in others.',
  'Return JSON: {"songName": string|null, "filmOrAlbum": string|null, "singers": string[],',
  '"composers": string[], "lyricists": string[], "producers": string[], "others": string[]}',
].join(' ');

// Enough for any credit block; a long description is mostly links and promo text.
const MAX_DESCRIPTION_CHARS = 5000;
const MAX_NAME_WORDS = 6;

// "Shakeel  Azmi's" and "shakeel azmi" compare equal: case, spacing and quote style differ between
// a description and what Gemini copies out of it.
function comparable(value) {
  return String(value)
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// A name is kept only when it is written in the description and reads like a name, so nothing Gemini
// recalls or paraphrases reaches the register or the member's credit list.
function groundedIn(description) {
  const haystack = comparable(description);
  const isGrounded = (value) => {
    const name = nonEmpty(value);
    if (!name || /[!?]/.test(name)) return null;
    if (name.split(/\s+/).length > MAX_NAME_WORDS) return null;
    return haystack.includes(comparable(name)) ? name : null;
  };
  const list = (value) => [...new Set((Array.isArray(value) ? value : []).map(isGrounded).filter(Boolean))];
  return { one: isGrounded, list };
}

// Returns { songName, filmOrAlbum, singers[], composers[], lyricists[], producers[], others[] }, every
// value found in the description, or null when Gemini is unconfigured, fails, or finds no credit.
// Never throws: the caller reads the description by its labels instead.
export async function parseVideoDescription({ description }) {
  if (!isGeminiConfigured() || !nonEmpty(description)) return null;

  const input = description.slice(0, MAX_DESCRIPTION_CHARS);
  const body = {
    contents: [{ parts: [{ text: `${DESCRIPTION_PROMPT}\n\nDESCRIPTION:\n${input}` }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
  };

  try {
    const response = await fetch(
      `${API_BASE}/${env.GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(env.GEMINI_REQUEST_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      logger.warn({ status: response.status }, 'Gemini description parse failed, reading the credit labels instead');
      return null;
    }

    const payload = await response.json();
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;

    const parsed = JSON.parse(text);
    const grounded = groundedIn(input);
    const result = {
      songName: grounded.one(parsed?.songName),
      filmOrAlbum: grounded.one(parsed?.filmOrAlbum),
      singers: grounded.list(parsed?.singers),
      composers: grounded.list(parsed?.composers),
      lyricists: grounded.list(parsed?.lyricists),
      producers: grounded.list(parsed?.producers),
      others: grounded.list(parsed?.others),
    };
    const anyCredit = ['singers', 'composers', 'lyricists', 'producers', 'others'].some((key) => result[key].length);
    return anyCredit ? result : null;
  } catch (err) {
    logger.warn({ err }, 'Gemini description parse errored, reading the credit labels instead');
    return null;
  }
}

export const geminiService = { isGeminiConfigured, parseVideoTitle, parseVideoDescription };
