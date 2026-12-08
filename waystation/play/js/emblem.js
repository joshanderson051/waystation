// ============================================================
// Emblem: the player's own small picture, chosen from a set drawn in gold on a coloured disc.
// Classic script; exposes the `Emblem` global. The hub loads the same file (tools/build-hub.mjs copies it), and so does
// Port Solace (its own copy in waystation/play/js).
//
// What a player has: { id, bg }: one of EMBLEMS and one of COLOURS. Nobody is blank: until a player picks, theirs is
// worked out from the account id (Emblem.of), so the same account shows the same emblem everywhere with nothing stored.
//
// Where a choice is kept (no account service change is needed for any of it):
//   - this browser: localStorage['bta.emblem'] = { uid, id, bg, at }
//   - the hub hands it to a world it opens (?em=<id>.<bg>.<when>, read once here and dropped from the address)
//   - a world keeps it in the save's settings (profile.settings.emblem), so the cloud save carries it to other devices
// The account service does not hold it yet, so a choice made on one device reaches the hub of another only through a
// world's cloud save. Emblem.of(userId, saved) takes whichever is newest.
//
// Drawing: Emblem.svg({ id, bg }, size) returns an <svg> string, crisp at any size (legible from 28 px).
// Emblem.forPlayer(playerId) is the same default for any other player (a league row, a rival card).
// ============================================================
'use strict';

const Emblem = (() => {
  const KEY = 'bta.emblem';
  // 32 x 32, drawn with a 1.9 px round gold line; `f` marks shapes that are filled as well
  const EMBLEMS = [
    { id: 'owl', name: 'Owl', world: 'greece', d: 'M8.500 8c2 1.500 4.500 2 7.500 2s5.500-.500 7.500-2c.500 2 .500 4 0 6 .500 1.500.800 3 .800 4.500 0 5-3.600 8.500-8.300 8.500s-8.300-3.500-8.300-8.500c0-1.500.300-3 .800-4.500-.500-2-.500-4 0-6z M12.300 12.200a3.100 3.100 0 1 0 .01 0z M19.700 12.200a3.100 3.100 0 1 0 .01 0z M16 18l-1.200 2.200h2.400z M12.300 15.300h.01 M19.700 15.300h.01' },
    { id: 'laurel', name: 'Laurel', world: 'greece', d: 'M16 26c-6-1-9.500-5.500-9.500-11.500 M16 26c6-1 9.500-5.500 9.500-11.500 M6.600 18c-2-.5-3-2-3-4 2 0 3 1.200 3 4z M8 22.500c-2.200.3-3.700-.7-4.500-2.500 2-.6 3.500.2 4.500 2.500z M6.800 13.500c-1.700-1.200-2-3-1.300-4.800 1.800.8 2.300 2.500 1.300 4.800z M25.400 18c2-.5 3-2 3-4-2 0-3 1.200-3 4z M24 22.500c2.200.3 3.700-.7 4.500-2.500-2-.6-3.500.2-4.500 2.500z M25.200 13.500c1.700-1.200 2-3 1.300-4.800-1.800.8-2.300 2.500-1.300 4.800z M11.500 25.200c-1.800 1.300-3.600 1.200-5-.2 1.500-1.400 3.300-1.300 5 .2z M20.500 25.200c1.800 1.300 3.600 1.200 5-.2-1.500-1.400-3.300-1.300-5 .2z' },
    { id: 'helmet', name: 'Helmet', world: 'greece', d: 'M8 26V14.500C8 9.500 11.500 6 16 6s8 3.500 8 8.500V26h-4.500v-6.500L16 22l-3.500-2.500V26z M12.500 15.500h2.500 M17 15.500h2.500 M16 6V3.500 M11 4c3-2 7-2 10 0' },
    { id: 'eagle', name: 'Eagle standard', world: 'rome', d: 'M16 10.500c-1.500-2.500-4.500-4-9-4-1 0-2 .200-3 .500 1 1.800 2.500 3 4.500 3.500-1.200.500-2.500.500-3.800.200 1.300 2.500 3.500 4 6.300 4 1.800 0 3.500-.600 5-1.700 1.500 1.100 3.200 1.700 5 1.700 2.800 0 5-1.500 6.300-4-1.300.300-2.600.300-3.800-.200 2-.500 3.500-1.700 4.500-3.500-1-.300-2-.500-3-.500-4.500 0-7.500 1.500-9 4z M16 4.200a2.100 2.100 0 1 0 .01 0z M16 13v15 M12 28h8 M12.500 17.500h7v4h-7z' },
    { id: 'column', name: 'Temple', world: 'rome', d: 'M4.500 27h23 M6.500 23.500h19 M5.500 12h21L16 5z M9 12v11.500 M13.700 12v11.500 M18.300 12v11.500 M23 12v11.500' },
    { id: 'wolf', name: 'She-wolf', world: 'rome', d: 'M7 6l3 5.500C8.500 13 8 15 8 17c0 3 2 5.500 4.500 7L16 27l3.500-3c2.500-1.500 4.500-4 4.500-7 0-2-.5-4-2-5.500L25 6l-5.500 3.500h-7z M12.300 16l2.200 1 M19.700 16l-2.200 1 M14.500 22.500L16 24l1.500-1.500' },
    { id: 'dragon', name: 'Dragon', world: 'china', d: 'M23 6.500c-3.500-1.500-8-.5-9.500 3-1.300 3 .5 5.300 3.500 6 3 .7 5 2 4.500 4.800-.6 3.200-4.500 4.700-8.500 4.200-3-.4-5.500-2-6.500-4.500 M23 6.500L26.500 5l-1 3.500L28 10l-3.500 1.500C23 12 21.500 11.500 21 10.500 M21 8.300h.01 M6.500 20l-2.500-.5 2 2.500 M11 9l-2.500-2.500 M13 12.500l-3.500-.500 M21.500 17l3 1 M20.500 21.500l2.500 2.500' },
    { id: 'pagoda', name: 'Pagoda', world: 'china', d: 'M16 3v3.500 M9 11c3-.5 5.500-2 7-4.500 1.500 2.500 4 4 7 4.500 M11 11v4.500h10V11 M7 20c3.500-.5 6-2 9-4.500 3 2.500 5.500 4 9 4.500 M9.500 20v7h13v-7 M14 27v-3.500h4V27 M5.500 27h21' },
    { id: 'lotus', name: 'Lotus', world: 'china', d: 'M16 6c2.500 3 3.500 6 3.500 9S18.500 21 16 23c-2.500-2-3.500-5-3.500-8S13.500 9 16 6z M19.500 14.500c2.500-1.500 5-2 7.500-1.500-.5 4.500-3.500 8-8 9.500 M12.500 14.500C10 13 7.500 12.500 5 13c.5 4.500 3.500 8 8 9.500 M6 26c3 1.500 6.500 1.500 10-.5 3.500 2 7 2 10 .5' },
    { id: 'ankh', name: 'Ankh', world: 'egypt', d: 'M16 15.500c-3-2.500-4.500-4.500-4.500-7a4.500 4.500 0 0 1 9 0c0 2.500-1.500 4.500-4.500 7z M16 15.500V28 M9 18.500h14' },
    { id: 'horus', name: 'Eye of Horus', world: 'egypt', d: 'M3.500 13.500C8 9.500 14 8 19 9.500c3.500 1 6.500 3 9.500 5-3.500 3-8 4.500-12.500 4.500-5 0-9-2-12.500-5.500z M16 14.200a2.600 2.600 0 1 0 .01 0z M16 19v6.500 M11 18.500c-.5 4-2.500 6.500-6 7.500 M19.500 19c2 3.500 5 4.500 8 3-.5 2-2 3-4 3' },
    { id: 'pyramid', name: 'Pyramid', world: 'egypt', d: 'M3.500 26L15 6.500 28.500 26z M15 6.500L19.500 26 M23.500 9.500a2.500 2.500 0 1 0 .01 0z M7.500 19.400h9.500 M5.500 22.800h13' },
    { id: 'jaguar', name: 'Jaguar', world: 'maya', d: 'M7.500 5.500c-1.500 2-1.500 4.500-.5 6.500C6 14 5.500 16 6 18.500 7 23 11 27 16 27s9-4 10-8.500c.5-2.500 0-4.500-1-6.500 1-2 1-4.500-.5-6.500-2 .3-3.700 1.200-5 2.800-2.200-.8-4.800-.8-7 0-1.300-1.600-3-2.500-5-2.800z M11.500 15.500l2.500 1.200 M20.500 15.500L18 16.700 M14.200 20.500h3.600L16 22.500z M16 22.500v2 M9.500 20h.01 M22.500 20h.01 M10.500 22.800h.01 M21.500 22.800h.01' },
    { id: 'stepped', name: 'Stepped temple', world: 'maya', d: 'M3.500 27h25 M5.500 27v-4.500h4V18h4v-4.500h5V18h4v4.500h4V27 M13.500 13.500V9h5v4.500 M14.800 9V5.500h2.400V9 M16 27v-9' },
    { id: 'quetzal', name: 'Quetzal feather', world: 'maya', d: 'M8 27c0-10 5-19 15.500-22.500C22.500 15 17 23 8 27z M8 27l11.500-16.500 M12.300 20.800l-2.800-3.300 M15.200 16.600l-2.400-4 M18 12.600l-1.500-3.800 M13.800 18.600l5 .400 M16.600 14.600l4.600-.300' },
    { id: 'star', name: 'Sheriff star', world: 'oldwest', d: 'M16 4l3.200 6.500 7.200 1-5.200 5.100 1.200 7.200L16 20.400 9.600 23.800l1.200-7.200-5.200-5.100 7.200-1z M16 13a2.600 2.600 0 1 0 .01 0z M16 2.600h.01 M27.800 11.200h.01 M4.200 11.200h.01 M23.300 25.300h.01 M8.700 25.300h.01' },
    { id: 'horseshoe', name: 'Horseshoe', world: 'oldwest', d: 'M9 27h4.500v-3c-3-1.500-4.500-4-4.500-8 0-4.500 3-7.500 7-7.500s7 3 7 7.500c0 4-1.500 6.500-4.500 8v3H23c3.500-2.500 5.500-6 5.500-11C28.500 9.500 23.500 4 16 4S3.500 9.500 3.500 16c0 5 2 8.500 5.500 11z M7.500 12h.01 M24.500 12h.01 M6.200 18h.01 M25.800 18h.01 M12 6.800h.01 M20 6.800h.01' },
    { id: 'cactus', name: 'Cactus', world: 'oldwest', d: 'M13.500 27V8a2.500 2.500 0 0 1 5 0v19 M13.500 19H10a3 3 0 0 1-3-3v-4 M18.500 16H22a3 3 0 0 0 3-3V9.500 M6 27h20 M24.500 4.500l1.200 1.200 M27 7h1.500' },
    { id: 'longship', name: 'Longship', world: 'norse', d: 'M3.500 19c1.500 4.500 6 6.500 12.500 6.500S27 23.500 28.500 19c-4 1.500-8 2-12.500 2s-8.500-.5-12.500-2z M3.500 19c0-2.500 1-4 3-4.500-1 .5-.8 2 .5 2.500 M28.500 19c0-2.500-1-4-3-4.500 1 .5.800 2-.5 2.500 M16 21V4.500 M9 7h14l-1.500 9.500h-11z M12.500 7l-.5 9.500 M19.500 7l.5 9.500' },
    { id: 'hammer', name: 'Hammer', world: 'norse', d: 'M16 11v16.500 M13.800 27.500h4.400 M8 5.500h16v6H8z M8 8.500L5 7v3z M24 8.500L27 7v3z M14 11v2.500h4V11' },
    { id: 'rune', name: 'Rune stone', world: 'norse', d: 'M9 27.500L7.500 12c0-5 3.500-8 8.500-8s8.500 3 8.500 8L23 27.500z M16 9.500v13 M16 12l4.500-2.500 M16 15.500l4.500-2.500 M16 19l-4.500 2.500' },
    { id: 'planet', name: 'Ringed world', world: 'portsolace', d: 'M16 8.500a7.500 7.500 0 1 0 .01 0z M9.300 12.700C5.500 15 3.300 17.400 4 19c1 2.200 7.300 1.300 14-1.800s11.300-7.500 10.300-9.700c-.6-1.400-3.400-1.500-7.200-.6 M25.500 23.500l.9 1.800 1.800.9-1.800.9-.9 1.800-.9-1.800-1.800-.9 1.800-.9z' },
    { id: 'rocket', name: 'Courier', world: 'portsolace', d: 'M16 3.500c3.500 3 5 7 5 11.500v6H11v-6c0-4.500 1.500-8.500 5-11.500z M11 17l-3.500 3.500V25l3.500-2 M21 17l3.500 3.500V25L21 23 M16 10.500a2.200 2.200 0 1 0 .01 0z M14 24v2.500 M18 24v2.500 M16 24.500V29' },
    { id: 'station', name: 'Way station', world: 'portsolace', d: 'M16 11.500a4.500 4.500 0 1 0 .01 0z M16 4v7.500 M16 20.500V28 M4 16h7.500 M20.500 16H28 M14 4h4 M14 28h4 M4 14v4 M28 14v4 M8 8l1.800 1.800 M24 8l-1.800 1.800 M8 24l1.800-1.800 M24 24l-1.800-1.800' },
    { id: 'shield', name: 'Shield', world: '', d: 'M16 4l9.500 3v8c0 6-4 10.500-9.500 13-5.500-2.500-9.500-7-9.500-13V7z M16 4v24 M6.500 13.500h19' },
    { id: 'crown', name: 'Crown', world: '', d: 'M5.500 23.500L4 10l6.500 5.500L16 6.500l5.500 9L28 10l-1.500 13.500z M5.500 27h21 M16 18.500a1.600 1.600 0 1 0 .01 0z M4 8.200h.01 M28 8.200h.01 M16 4.600h.01' },
    { id: 'sun', name: 'Sun', world: '', d: 'M16 10a6 6 0 1 0 .01 0z M16 3v3.500 M16 25.500V29 M3 16h3.500 M25.500 16H29 M6.800 6.800l2.500 2.500 M22.700 22.700l2.500 2.500 M25.200 6.800l-2.500 2.500 M9.300 22.700l-2.500 2.500' },
    { id: 'swords', name: 'Crossed swords', world: '', d: 'M6 5l14.500 14.500 M26 5L11.500 19.500 M6 5v3.500 M6 5h3.500 M26 5v3.500 M26 5h-3.500 M17.500 22.500l5-5 M14.500 22.500l-5-5 M21 21l4.500 4.500 M11 21l-4.500 4.500 M26.300 27.300l1-1 M5.700 27.300l-1-1' },
    { id: 'anchor', name: 'Anchor', world: '', d: 'M16 9.500V27 M16 4.500a2.500 2.500 0 1 0 .01 0z M11 13.500h10 M5.500 18.500c.5 5 4.500 8.500 10.500 8.500s10-3.500 10.500-8.500 M5.500 18.500L3.500 21.500 M5.500 18.500l3 2 M26.500 18.500l2 3 M26.500 18.500l-3 2' },
    { id: 'tower', name: 'Tower', world: '', d: 'M9 28V12.500h14V28 M7 12.500V6h3.500v3h3.500V6h4v3h3.500V6H25v6.500z M13.500 28v-5.500a2.500 2.500 0 0 1 5 0V28 M16 15.500v3.500 M5.500 28h21' },
    { id: 'torch', name: 'Torch', world: '', d: 'M13 17h6l-1.500 11h-3z M11.500 17h9 M16 3.500c3 2.500 4.500 5 4.500 7.500 0 2.500-2 4-4.500 4s-4.500-1.500-4.500-4c0-1.500.5-2.800 1.500-4 .5 1.500 1.200 2.200 2 2.500-.3-2 .1-4 1-6z' },
    { id: 'wheat', name: 'Harvest', world: '', d: 'M16 28V9 M16 9c-2-1-2.500-3-1.500-5.500 2 1 2.800 3 1.500 5.500z M16 14c-3 .5-5-1-5.500-4 3-.5 5 1 5.500 4z M16 14c3 .5 5-1 5.500-4-3-.5-5 1-5.500 4z M16 19.500c-3 .5-5-1-5.500-4 3-.5 5 1 5.500 4z M16 19.500c3 .5 5-1 5.500-4-3-.5-5 1-5.500 4z M16 25c-3 .5-5-1-5.500-4 3-.5 5 1 5.500 4z M16 25c3 .5 5-1 5.500-4-3-.5-5 1-5.500 4z' },
    { id: 'compass', name: 'Compass', world: '', d: 'M16 4.500a11.500 11.500 0 1 0 .01 0z M16 8l2.500 8-2.500 8-2.500-8z M8 16l8-2.500 8 2.500-8 2.500z M16 2.500v2 M16 27.500v2 M2.500 16h2 M27.500 16h2' },
    { id: 'key', name: 'City key', world: '', d: 'M11 7a5.500 5.500 0 1 0 .01 0z M15 16.500L26.500 28 M21 22.500l3-3 M24 25.500l2.500-2.500 M11 10.300a2.200 2.200 0 1 0 .01 0z' },
    { id: 'moon', name: 'Crescent', world: '', d: 'M21 5C15 5.500 10.500 10 10.500 16S15 26.500 21 27c-6.500 2-14.500-3-14.500-11S14.500 3 21 5z M23 11l.9 2.200 2.200.9-2.200.9-.9 2.200-.9-2.200-2.200-.9 2.200-.9z' },
    { id: 'mountain', name: 'Summit', world: '', d: 'M3 26L12 9l4.500 8 3-4.500L29 26z M12 9l-2.800 5.300 2.800 1.700 2.200-2.200 M19.500 12.500l-1.300 2 2.300 1.500 1.500-1' },
  ];
  // the disc behind the glyph: [name, light, dark]
  const COLOURS = [
    ['Umber', '#4a3a1c', '#1e1810'], ['Crimson', '#8a2a22', '#3a0f0c'], ['Royal blue', '#27488f', '#0e1d42'], ['Emerald', '#1f6b4a', '#0b2b1d'],
    ['Purple', '#5b2f86', '#22113a'], ['Teal', '#1c6a72', '#0a2a2f'], ['Bronze', '#8a5a1e', '#38230a'], ['Slate', '#4b5563', '#1b2028'],
  ];
  const BY_ID = Object.fromEntries(EMBLEMS.map((e, i) => [e.id, i]));
  const store = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } };
  const readStored = () => { try { const s = store(), v = s && s.getItem(KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  const valid = v => !!(v && typeof v === 'object' && typeof v.id === 'string' && v.id in BY_ID && Number.isInteger(v.bg) && v.bg >= 0 && v.bg < COLOURS.length);
  const clean = v => (valid(v) ? { id: v.id, bg: v.bg, ...(Number.isFinite(v.at) ? { at: v.at } : {}) } : null);
  // a small, stable hash of the account id (FNV-1a): the same account has the same default emblem on every device
  function hash(s) { let h = 0x811c9dc5; const t = String(s == null ? '' : s); for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
  function forPlayer(id) { const h = hash(id || 'guest'); return { id: EMBLEMS[h % EMBLEMS.length].id, bg: (h >>> 8) % COLOURS.length }; }

  // "?em=<id>.<bg>.<when>" from the hub's link into a world: read once as the page loads, kept here when it is newer than
  // what this browser holds, and dropped from the address.
  (function fromAddress() {
    try {
      if (typeof location === 'undefined' || typeof URL === 'undefined') return;
      const u = new URL(location.href), raw = u.searchParams.get('em');
      if (raw == null) return;
      u.searchParams.delete('em');
      if (typeof history !== 'undefined' && history.replaceState) history.replaceState(history.state ?? null, '', u.pathname + u.search + u.hash);
      const m = /^([a-z]+)\.(\d)\.(\d{1,15})$/.exec(raw), h = m ? clean({ id: m[1], bg: Number(m[2]), at: Number(m[3]) }) : null;
      const st = readStored();
      if (h && h.at <= Date.now() + 864e5 && !(valid(st) && st.at >= h.at)) { const s = store(); if (s) s.setItem(KEY, JSON.stringify({ uid: (st && st.uid) || '', ...h })); }
    } catch (e) { /* the address stays as it is */ }
  })();

  // The player's emblem: the newest of the choice kept in this browser for this account and `saved` (what the world's
  // save carries); with neither, the default worked out from the account id.
  function of(userId, saved) {
    const uid = userId == null ? '' : String(userId), st = readStored();
    const mine = st && (st.uid === uid || !st.uid || !uid) ? clean(st) : null;
    const cands = [mine, clean(saved)].filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0));
    return cands.length ? { id: cands[0].id, bg: cands[0].bg, at: cands[0].at || 0 } : forPlayer(uid);
  }
  // true when the player has chosen (so a default is never written into a save or a link)
  function chosen(userId, saved) { return of(userId, saved).at > 0; }
  const listeners = [];
  // A choice: kept in this browser with its time; listeners (the hub's button, a world's save) hear of it.
  function set(userId, v) {
    const c = clean(v); if (!c) return null;
    const rec = { uid: userId == null ? '' : String(userId), id: c.id, bg: c.bg, at: Date.now() };
    try { const s = store(); if (s) s.setItem(KEY, JSON.stringify(rec)); } catch (e) { /* private mode: this page only */ }
    for (const fn of listeners.slice()) { try { fn(rec); } catch (e) { /* a listener's own trouble */ } }
    return rec;
  }
  const param = v => (valid(v) && v.at > 0 ? `${v.id}.${v.bg}.${Math.floor(v.at)}` : '');

  // ---------------------------------------------------------- drawing
  let seq = 0;
  function svg(v, size = 44, o = {}) {
    const e = EMBLEMS[BY_ID[v && v.id]] || EMBLEMS[0], c = COLOURS[v && Number.isInteger(v.bg) ? v.bg : 0] || COLOURS[0], g = `em${++seq}`;
    const ring = o.ring === false ? '' : `<circle cx="22" cy="22" r="20.800" fill="none" stroke="#f0c870" stroke-width="1.500"/><circle cx="22" cy="22" r="18.700" fill="none" stroke="rgba(255,240,200,.22)" stroke-width="1"/>`;
    return `<svg class="emblem" viewBox="0 0 44 44" width="${size}" height="${size}" aria-hidden="true" focusable="false"><defs><radialGradient id="${g}" cx="50%" cy="30%" r="75%"><stop offset="0" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></radialGradient></defs><circle cx="22" cy="22" r="21" fill="url(#${g})"/>${ring}<g transform="translate(7.500 7.500) scale(.906)" fill="none" stroke="#f6d488" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round"><path d="${e.d}"/></g></svg>`;
  }
  const nameOf = v => { const e = EMBLEMS[BY_ID[v && v.id]]; return e ? e.name : ''; };

  // ---------------------------------------------------------- the picker
  // picker(host, current, onPick): a grid of every emblem on the chosen colour, and the eight colours under it.
  // Buttons are 48 px, the choice is announced (aria-pressed), and onPick({id, bg}) runs on every change.
  const CSS = `
.em-pick{display:grid;gap:12px;margin:0;padding:0;text-align:left}
.em-pick *{box-sizing:border-box}
.em-pick .em-now{display:flex;align-items:center;gap:12px;min-height:56px}
.em-pick .em-now svg{flex:none;filter:drop-shadow(0 2px 6px rgba(0,0,0,.5))}
.em-pick .em-now b{display:block;font-weight:600;font-size:16px;line-height:1.25;color:#fff6e2}
.em-pick .em-now span{display:block;font-size:13px;line-height:1.3;color:#cfc3ab}
.em-pick .em-label{margin:0;font-size:12px;line-height:1.3;letter-spacing:.14em;text-transform:uppercase;color:#f0c870}
.em-pick .em-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(48px,1fr));gap:6px;max-height:min(38vh,280px);overflow-y:auto;overscroll-behavior:contain;padding:3px;margin:-3px;-webkit-overflow-scrolling:touch}
.em-pick .em-cols{display:grid;grid-template-columns:repeat(4,minmax(44px,1fr));gap:6px}
.em-pick button{display:grid;place-items:center;min-width:0;width:100%;aspect-ratio:1;min-height:44px;padding:0;border:0;border-radius:50%;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;transition:transform .12s ease-out,box-shadow .12s ease-out}
.em-pick button svg{width:100%;height:100%;max-width:52px;max-height:52px;display:block}
.em-pick button:active{transform:scale(.92)}
.em-pick button[aria-pressed="true"]{box-shadow:0 0 0 2px #17130d,0 0 0 4px #fff3cf,0 0 14px rgba(240,200,112,.7)}
.em-pick button:focus-visible{outline:2px solid #fff6e2;outline-offset:2px}
.em-pick .em-cols button{aspect-ratio:auto;height:44px;max-width:44px;justify-self:center}
.em-pick .em-cols i{display:block;width:28px;height:28px;border-radius:50%;border:1.500px solid #f0c870}
@media (prefers-reduced-motion:reduce){.em-pick button{transition:none}}
`;
  let styled = false;
  function style() {
    if (styled || typeof document === 'undefined') return; styled = true;
    const s = document.createElement('style'); s.setAttribute('data-emblem', ''); s.textContent = CSS; document.head.appendChild(s);
  }
  function picker(host, current, onPick) {
    style();
    let cur = clean(current) || forPlayer('');
    const draw = () => {
      host.innerHTML = `<div class="em-pick"><div class="em-now">${svg(cur, 56)}<div><b>${nameOf(cur)}</b><span>${COLOURS[cur.bg][0]}. Shown on your account and beside your name in the league.</span></div></div>
<p class="em-label" id="em-l1">Emblem</p><div class="em-grid" role="group" aria-labelledby="em-l1">${EMBLEMS.map(e => `<button type="button" data-em="${e.id}" aria-pressed="${e.id === cur.id}" aria-label="${e.name}" title="${e.name}">${svg({ id: e.id, bg: cur.bg }, 48)}</button>`).join('')}</div>
<p class="em-label" id="em-l2">Colour</p><div class="em-cols" role="group" aria-labelledby="em-l2">${COLOURS.map((c, i) => `<button type="button" data-bg="${i}" aria-pressed="${i === cur.bg}" aria-label="${c[0]}" title="${c[0]}"><i style="background:radial-gradient(circle at 50% 30%,${c[1]},${c[2]} 75%)"></i></button>`).join('')}</div></div>`;
    };
    draw();
    host.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('button[data-em], button[data-bg]');
      if (!b || !host.contains(b)) return;
      const top = host.querySelector('.em-grid') ? host.querySelector('.em-grid').scrollTop : 0;
      cur = b.dataset.em ? { id: b.dataset.em, bg: cur.bg } : { id: cur.id, bg: Number(b.dataset.bg) };
      draw();
      const g = host.querySelector('.em-grid'); if (g) g.scrollTop = top;
      const again = host.querySelector(b.dataset.em ? `button[data-em="${cur.id}"]` : `button[data-bg="${cur.bg}"]`);
      if (again) { try { again.focus({ preventScroll: true }); } catch (err) { /* a nicety */ } }
      if (typeof onPick === 'function') onPick({ id: cur.id, bg: cur.bg });
    });
    return { get value() { return { id: cur.id, bg: cur.bg }; } };
  }

  return { EMBLEMS, COLOURS, of, set, chosen, forPlayer, svg, nameOf, picker, param, clean, on: fn => { if (typeof fn === 'function') listeners.push(fn); } };
})();
