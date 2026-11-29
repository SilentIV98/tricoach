// Data layer: everything is cached on the phone (localStorage) and, when a
// GitHub data repository is connected, mirrored there so the sync job can
// send workouts to Garmin and write back what she completed.

const KEY = 'tricoach.';
const FILES = {
  profile: 'data/profile.json',
  plan: 'data/plan.json',
  activities: 'garmin/activities.json',
  daily: 'garmin/daily.json',
  pushed: 'garmin/pushed.json',
  status: 'garmin/status.json',
};
const LOCAL_ONLY_WRITES = ['profile', 'plan']; // the app writes these; the sync job writes the rest

function read(name, fallback) {
  try {
    const v = localStorage.getItem(KEY + name);
    return v == null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
function write(name, value) {
  try { localStorage.setItem(KEY + name, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

const b64encode = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)));
function b64encodeLarge(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));

export class Store {
  constructor() {
    const navDe = (navigator.language || '').toLowerCase().startsWith('de');
    this.settings = read('settings', { lang: navDe ? 'de' : 'en', repo: '', token: '' });
    this.data = {};
    for (const k of Object.keys(FILES)) this.data[k] = read(k, null);
    this.shas = read('shas', {});
    this.dirty = new Set(read('dirty', []));
  }

  get connected() { return Boolean(this.settings.repo && this.settings.token); }

  saveSettings(patch) {
    Object.assign(this.settings, patch);
    write('settings', this.settings);
  }

  get(name) { return this.data[name]; }

  set(name, value) {
    this.data[name] = value;
    write(name, value);
    if (LOCAL_ONLY_WRITES.includes(name)) {
      this.dirty.add(name);
      write('dirty', [...this.dirty]);
    }
  }

  // ---------- GitHub ----------
  async gh(path, opts = {}) {
    const res = await fetch(`https://api.github.com/repos/${this.settings.repo}${path}`, {
      ...opts,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.settings.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      },
      cache: 'no-store',
    });
    return res;
  }

  async testConnection() {
    const r = await this.gh('');
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const j = await r.json();
    return { private: j.private, name: j.full_name };
  }

  async pullFile(name) {
    const r = await this.gh(`/contents/${FILES[name]}`);
    if (r.status === 404) return false;
    if (!r.ok) throw new Error(`GitHub ${r.status} on ${FILES[name]}`);
    const j = await r.json();
    let text;
    if (j.content) text = b64decode(j.content);
    else {
      // Files over 1 MB come without inline content: fetch the raw blob.
      const raw = await this.gh(`/git/blobs/${j.sha}`);
      text = b64decode((await raw.json()).content);
    }
    this.shas[FILES[name]] = j.sha;
    write('shas', this.shas);
    if (!this.dirty.has(name)) {
      this.data[name] = JSON.parse(text);
      write(name, this.data[name]);
    }
    return true;
  }

  async pushFile(name) {
    const path = FILES[name];
    const body = {
      message: `app: update ${path}`,
      content: b64encodeLarge(JSON.stringify(this.data[name], null, 1)),
    };
    // Always fetch the current sha first, so a stale cache never blocks a save.
    const head = await this.gh(`/contents/${path}`);
    if (head.ok) body.sha = (await head.json()).sha;
    const r = await this.gh(`/contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`GitHub ${r.status} saving ${path}`);
    const j = await r.json();
    this.shas[path] = j.content.sha;
    write('shas', this.shas);
    this.dirty.delete(name);
    write('dirty', [...this.dirty]);
  }

  // Push local edits, then pull everything. Returns true if anything was fetched.
  async sync() {
    if (!this.connected) return false;
    for (const name of [...this.dirty]) {
      if (this.data[name] != null) await this.pushFile(name);
    }
    const results = await Promise.all(Object.keys(FILES).map((n) => this.pullFile(n).catch(() => false)));
    return results.some(Boolean);
  }

  async triggerGarminSync() {
    const r = await this.gh('/actions/workflows/sync.yml/dispatches', {
      method: 'POST',
      body: JSON.stringify({ ref: 'main' }),
    });
    if (!r.ok && r.status !== 204) throw new Error(`GitHub ${r.status}`);
  }

  exportAll() {
    return JSON.stringify({ exportedAt: new Date().toISOString(), settings: { ...this.settings, token: '' }, data: this.data }, null, 1);
  }

  importAll(json) {
    const j = JSON.parse(json);
    if (j.settings) this.saveSettings({ lang: j.settings.lang, repo: j.settings.repo || this.settings.repo });
    for (const k of Object.keys(FILES)) {
      if (j.data?.[k] != null) this.set(k, j.data[k]);
    }
  }

  reset() {
    Object.keys(localStorage).filter((k) => k.startsWith(KEY)).forEach((k) => localStorage.removeItem(k));
  }
}
