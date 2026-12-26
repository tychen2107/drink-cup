export function records(data) {
  const result = new Map();
  function add(kind, key, value) {
    // Keep the saved comparison snapshot independent of the editable journal.
    result.set(kind + '-' + encodeURIComponent(key), {kind, key, value: structuredClone(value)});
  }
  for (const entry of data.entries) add('entry', entry.id, entry);
  for (const kind of ['notes', 'nodrink', 'tasteTips']) {
    for (const [key, value] of Object.entries(data[kind] || {})) add(kind, key, value);
  }
  for (const key of ['start', 'favs', 'theme']) {
    if (data[key] !== undefined) add('setting', key, data[key]);
  }
  return result;
}

export function journal(documents, start) {
  const data = {start, entries: [], notes: {}, nodrink: {}, favs: [], tasteTips: {}};
  for (const {kind, key, value, removed} of documents) {
    if (removed) continue;
    if (kind === 'entry') data.entries.push(value);
    if (kind === 'notes' || kind === 'nodrink' || kind === 'tasteTips') {
      Object.defineProperty(data[kind], key, {value, enumerable: true, writable: true, configurable: true});
    }
    if (kind === 'setting' && ['start', 'favs', 'theme'].includes(key)) data[key] = value;
  }
  return data;
}

export function changes(previous, next) {
  const result = [];
  for (const [id, record] of next) {
    if (JSON.stringify(record) !== JSON.stringify(previous.get(id))) result.push([id, record]);
  }
  for (const [id, {kind, key}] of previous) {
    if (!next.has(id)) result.push([id, {kind, key, removed: true}]);
  }
  return result;
}
