// Looks people up on Wikipedia and Wikimedia Commons. Used by the app and by tools/build-seed.mjs.
(function (root) {
  const WP = 'https://en.wikipedia.org/w/api.php', WC = 'https://commons.wikimedia.org/w/api.php';
  const PER_PERSON = 6;

  async function api(base, params) {
    const u = base + '?' + new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params });
    for (let i = 0; ; i++) {
      const r = await Wiki.fetch(u);
      if (r.status === 429 && i < 3) {
        await new Promise(ok => setTimeout(ok, 1000 * Math.min(60, (+r.headers.get('retry-after') || 5) + 1)));
        continue;
      }
      if (!r.ok) throw new Error('Wikipedia is not answering (' + r.status + ')');
      const j = await r.json();
      if (j.error) throw new Error(j.error.info || 'Wikipedia error');
      return j;
    }
  }

  // Short descriptions nearly always say "(born 1965)", "(1942–1995)", or name a kind of group.
  const isGroup = d => /\b(band|boy ?band|girl group|vocal group|duo|trio|musical group|hip hop group|pop group|comedy group|supergroup)\b/i.test(d || '');
  const isPerson = d => /\(born\b|\bborn \d{4}|\(\d{4}\s*[–-]\s*\d{4}\)|\(died \d{4}|\bPresident of|\b(actor|actress|singer|musician|rapper|comedian|director|filmmaker|athlete|player|politician|writer|author|artist|activist|entrepreneur|businessman|businesswoman|model|chef|journalist|host|personality|dancer|songwriter|boxer|gymnast|golfer|wrestler|racing driver)\b(?! (album|song|film))/i.test(d || '');
  const notPerson = d => /\b(album|song|film|series|episode|character|surname|given name|topics referred|disambiguation|list of|discography|filmography|tour|book|novel|video game)\b/i.test(d || '');
  const usable = d => (isGroup(d) || isPerson(d)) && !(notPerson(d) && !/\((born|\d{4}[–-])/.test(d));

  function toPerson(p) {
    const d = p.description || '';
    const died = (d.match(/\(\d{4}\s*[–-]\s*(\d{4})\)/) || [])[1];
    return { title: p.title, qid: (p.pageprops || {}).wikibase_item || '', desc: d, died: isGroup(d) ? 0 : +died || 0, group: isGroup(d), lead: p.pageimage || '' };
  }

  const PAGE = { prop: 'pageprops|description|pageimages', ppprop: 'wikibase_item|disambiguation', piprop: 'name', pilicense: 'free', pilimit: '20' };

  // Returns {match} when the name clearly means one person, otherwise {choices: [...]}, possibly empty.
  async function find(name) {
    const j = await api(WP, { action: 'query', titles: name, redirects: '1', ...PAGE });
    const p = ((j.query || {}).pages || [])[0];
    if (p && !p.missing && !p.invalid && !('disambiguation' in (p.pageprops || {})) && usable(p.description)) return { match: toPerson(p) };
    const s = await api(WP, { action: 'query', generator: 'search', gsrsearch: name, gsrlimit: '15', gsrnamespace: '0', ...PAGE });
    const choices = ((s.query || {}).pages || []).sort((a, b) => a.index - b.index)
      .filter(x => usable(x.description) && !('disambiguation' in (x.pageprops || {}))).slice(0, 6).map(toPerson);
    return { choices };
  }

  function sentences(text) {
    const safe = text.replace(/\([^()]*\)/g, '').replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1')
      .replace(/\b(Mr|Mrs|Ms|Dr|Jr|Sr|St|vs|No|[A-Z])\./g, '$1\u0001');
    return safe.split(/(?<=[.!?]["”']?)\s+(?=[A-Z"“])/).map(s => s.replace(/\u0001/g, '.').trim()).filter(s => s.length > 25);
  }
  const short = (s, n = 230) => s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n)) + '…';

  // Plain facts for someone who has no written snippets yet.
  async function facts(person) {
    const j = await api(WP, { action: 'query', titles: person.title, prop: 'extracts', exintro: '1', explaintext: '1' });
    const text = (((j.query || {}).pages || [])[0] || {}).extract || '';
    const ss = sentences(text), rest = ss.slice(1);
    const take = re => { const i = rest.findIndex(s => re.test(s)); return i < 0 ? '' : short(rest.splice(i, 1)[0]); };
    const know = take(/\b(best known|known for|famous for|rose to|breakthrough|gained|starred|hit|albums?|songs?)\b/i) || short(rest.shift() || '');
    const why = take(/\b(regarded|considered|called|dubbed|referred to|influential|one of the|most|icon|first)\b/i);
    const she = (text.match(/\b(she|her)\b/gi) || []).length, he = (text.match(/\b(he|his)\b/gi) || []).length;
    const who = person.desc.replace(/\s*\((born|\d{4}|died)[^)]*\)/, '');
    return { text, type: person.group ? 'g' : she > he ? 'w' : he > she ? 'm' : '',
      who: (who.charAt(0).toUpperCase() + who.slice(1)) || short(ss[0] || ''), know, why, bonus: rest.slice(0, 4).map(s => short(s)) };
  }

  const NOT_A_FACE = /statue|mural|wax|tussaud|grave|tomb|plaque|star on|walk of fame|hollywood star|signature|autograph|logo|poster|house|museum|exhibit|street|memorial|graffiti|painting|drawing|caricature|sculpture|bust\b|costume|impersonat|look-?alike|tribute|fan(s|\b)|cosplay|album|cover|billboard|handprint|stamp|guitar|dress\b|gown|shoes|car\b|jersey|trophy|ticket|crowd|audience|stage\b|building|mansion|birthplace|coin|medal|letter|magazine|advert|cake|doll|figurine|puppet|robot|hologram|protest|mug ?shot|funeral|cast of|premiere crowd|map|sign\b|flowers|death of|died|hands?\b|foot ?print|finger ?print|(square|hall|wall) of fame|\bhof\b|hwof|police|report|arrest|diagram|\bexam|grades|envelope|casa\b|estrella|monument|\blp\b|\d\dlp|\bbus\b|bus$|one sheet|infant|\bbaby\b|small boy|small girl|as a child|age \d\b|\bsr\d*$|\btrips?\b|historic site|\bera set\b|cash box|ritual|\bcast\b|last photograph|quilt|flag|clothes|impronte|lying in state|wedding|plane\b|studio (door|exterior)|ceremony to/i;
  // Usually more than one person in the picture.
  const SHARED = /\b(greets?|greeting|embraces?|congratulates?|meets?|meeting|hosts?|presents?|awards? .* to|standing over|next to|alongside|visits? with|versus|interviews?)\b|\bpresident\b.*\b(bush|clinton|obama|trump|reagan|johnson|biden)\b/i;
  const flat = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const plain = h => String(h || '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();

  function yearOf(m, title) {
    const d = plain((m.DateTimeOriginal || {}).value) + ' ' + title;
    const y = d.match(/(?<!\d)(18[5-9]\d|19\d\d|20[0-4]\d)(?!\d)/);
    return y ? +y[0] : 0;
  }

  // Decides whether a file is a safe solo photo of this person. Prefers missing out on a photo over showing the wrong face.
  function vet(page, person, isLead) {
    const ii = (page.imageinfo || [])[0];
    if (!ii || !ii.thumburl || !/^image\/(jpeg|png|webp)$/.test(ii.mime || '')) return null;
    if (page.imagerepository && page.imagerepository !== 'shared') return null; // fair-use files are local to Wikipedia
    const m = ii.extmetadata || {}, title = page.title.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' ');
    const lic = plain((m.LicenseShortName || {}).value);
    if (!lic || /fair use|non-free/i.test(lic)) return null;
    const year = yearOf(m, title);
    if (!isLead) {
      const t = flat(title), words = flat(person.title.replace(/\s*\(.*?\)/, '')).split(/[^a-z0-9]+/).filter(w => w.length > 1 && !/^(the|jr|sr)$/.test(w));
      if (!words.length || !words.every(w => t.includes(w))) return null;
      if (NOT_A_FACE.test(title)) return null;
      if (!person.group && SHARED.test(title)) return null;
      if (!person.group && /\b(and|with|&|y|et|und|meets?|vs)\b|,.*\b(and|&)\b/i.test(title)) return null;
      if (person.died && year > person.died) return null;
      if (Math.min(ii.width, ii.height) < 250) return null;
    }
    return { u: ii.thumburl.split('?')[0], p: page.title, y: year, a: plain((m.Artist || {}).value).slice(0, 60) || 'Unknown', l: lic.slice(0, 30) };
  }

  // Spreads the picks across the years, and skips near-duplicates from one event.
  function choose(photos, lead, n = PER_PERSON) {
    const out = lead ? [lead] : [], event = p => p.y + '|' + p.a + '|' + flat(p.p).replace(/[^a-z]+/g, '').slice(0, 40);
    const seen = new Set(out.map(event)), pool = [];
    for (const p of photos) { if (lead && p.p === lead.p) continue; const e = event(p); if (seen.has(e)) continue; seen.add(e); pool.push(p); }
    while (out.length < n && pool.length) {
      let best = 0, score = -1;
      pool.forEach((p, i) => { const s = p.y ? Math.min(20, ...out.map(o => o.y ? Math.abs(o.y - p.y) : 3)) : 0.5; if (s > score) { score = s; best = i; } });
      out.push(pool.splice(best, 1)[0]);
    }
    return out;
  }

  const INFO = { prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'DateTimeOriginal|LicenseShortName|Artist' };

  // `bad` lists files already marked wrong. `skip` lists files to avoid so "New photos" brings something different.
  async function photos(person, { bad = [], skip = [], lead: useLead = true } = {}) {
    let lead = null;
    if (person.lead && useLead) {
      const l = await api(WP, { action: 'query', titles: 'File:' + person.lead, ...INFO });
      lead = vet(((l.query || {}).pages || [])[0] || {}, person, true);
    }
    let found = [];
    if (person.qid) {
      const s = await api(WC, { action: 'query', generator: 'search', gsrnamespace: '6', gsrlimit: '50', gsrsearch: `haswbstatement:P180=${person.qid} filetype:bitmap`, ...INFO });
      found = ((s.query || {}).pages || []).sort((x, y) => x.index - y.index);
    }
    if (found.length < 25) {
      const s = await api(WC, { action: 'query', generator: 'search', gsrnamespace: '6', gsrlimit: '50', gsrsearch: `intitle:"${person.title.replace(/\s*\(.*?\)/, '')}" filetype:bitmap`, ...INFO });
      const have = new Set(found.map(x => x.title));
      found = found.concat(((s.query || {}).pages || []).sort((x, y) => x.index - y.index).filter(x => !have.has(x.title)));
    }
    if (lead && bad.includes(lead.p)) lead = null;
    const ok = found.map(p => vet(p, person, false)).filter(p => p && !bad.includes(p.p));
    const fresh = ok.filter(p => !skip.includes(p.p));
    return choose(fresh.length ? fresh : ok, lead);
  }

  const Wiki = { find, facts, photos, vet, choose, sentences, usable, toPerson, fetch: (...a) => root.fetch(...a) };
  root.Wiki = Wiki;
  if (typeof module !== 'undefined') module.exports = Wiki;
})(typeof self !== 'undefined' ? self : globalThis);
