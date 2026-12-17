// The entry preview in the CMS, made to look like a post on the site: the fonts, colours and layout of
// src/pages/[year]/[month]/[slug].astro (styles in preview.css), and Flickr links as real photos.
(() => {
  if (!window.CMS) return;
  const { React } = CMS;
  const { createElement: h, useEffect, useLayoutEffect, useRef, useState } = React;

  // Mirrors TRIP_START and TRIP_DAYS in src/config.ts.
  const TRIP_START = '2026-11-28';
  const TRIP_DAYS = 120;
  const DAY_MS = 24 * 60 * 60 * 1000;
  // Longest edge of the photo size shown in the preview.
  const MAX_EDGE = 1024;

  // Flickr's short links (flic.kr/p/…) write the photo ID in base 58, as in src/lib/flickr.ts.
  const BASE58 = '123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const decodeShortId = (code) => [...code].reduce((id, c) => id * 58n + BigInt(BASE58.indexOf(c)), 0n).toString();
  const PAGE_URL = /^https?:\/\/(?:www\.)?flickr\.com\/photos\/[^/\s]+\/(\d+)/;
  const SHORT_URL = /^https?:\/\/flic\.kr\/p\/([1-9a-km-zA-HJ-NP-Z]+)\/?$/;

  /** The photo ID in a Flickr photo URL or short link, or undefined. */
  const photoId = (url) => {
    const trimmed = (url ?? '').trim();
    const page = trimmed.match(PAGE_URL);
    if (page) return page[1];
    const short = trimmed.match(SHORT_URL);
    return short ? decodeShortId(short[1]) : undefined;
  };

  // Photos load with the API key that the photo picker in flickr.js keeps in this browser.
  const cache = new Map();
  const loadPhoto = (id) => {
    const key = window.flickrPicker.getKey();
    if (!key) return Promise.reject(Object.assign(new Error('Geen Flickr-API-key in deze browser'), { noKey: true }));
    const cacheKey = `${key}:${id}`;
    if (!cache.has(cacheKey)) {
      const request = window.flickrPicker.call('flickr.photos.getSizes', { photo_id: id }).then(({ sizes }) => {
        // Square sizes are crops; the site shows the photo uncropped.
        const fitting = sizes.size
          .filter((s) => !/square/i.test(s.label))
          .map((s) => ({ src: s.source, width: Number(s.width), height: Number(s.height) }))
          .sort((a, b) => Math.max(a.width, a.height) - Math.max(b.width, b.height));
        const size = fitting.filter((s) => Math.max(s.width, s.height) <= MAX_EDGE).at(-1) ?? fitting[0];
        if (!size) throw new Error('Flickr gaf geen formaten terug');
        return size;
      });
      request.catch(() => cache.delete(cacheKey));
      cache.set(cacheKey, request);
    }
    return cache.get(cacheKey);
  };

  /** Counts up whenever the API key changes, so photos that had no key load again. */
  const useKeyVersion = () => {
    const [version, setVersion] = useState(0);
    useEffect(() => {
      const bump = () => setVersion((v) => v + 1);
      window.addEventListener('flickr-key-change', bump);
      return () => window.removeEventListener('flickr-key-change', bump);
    }, []);
    return version;
  };

  function Photo({ id, url, cropped }) {
    const keyVersion = useKeyVersion();
    const [state, setState] = useState({ status: 'loading' });
    useEffect(() => {
      let current = true;
      setState({ status: 'loading' });
      if (!id) return setState({ status: 'error', message: 'Geen geldige Flickr-link' });
      loadPhoto(id).then(
        (size) => current && setState({ status: 'ok', size }),
        (error) => current && setState({ status: error.noKey ? 'nokey' : 'error', message: error.message }),
      );
      return () => {
        current = false;
      };
    }, [id, keyVersion]);

    if (state.status === 'ok') {
      const { src, width, height } = state.size;
      return h(
        'figure',
        { className: 'photo', style: cropped ? undefined : { '--ar': (width / height).toFixed(3) } },
        h('a', { href: url, target: '_blank', rel: 'noopener' }, h('img', { src, width, height, alt: `Flickr-foto ${id}`, loading: 'lazy' })),
      );
    }
    const note = {
      loading: 'Foto laden…',
      nokey: "Geen Flickr-API-key in deze browser. Vul hem in via 'Foto uit Flickr' in het Invoegen-menu om de foto te zien.",
      error: `Foto laden lukte niet: ${state.message}`,
    }[state.status];
    return h(
      'figure',
      { className: 'photo placeholder' },
      h('div', {}, h('strong', {}, id ? `Flickr-foto ${id}` : url), h('span', {}, note)),
    );
  }

  /**
   * One Flickr URL, or 2–3 on consecutive lines, from the editor components in index.html and flickr.js.
   * In the preview pane they become a photo or a row of photos, as on the site; in the editor itself
   * (the same toPreview is used there for inline components) a short label.
   */
  function Photos({ urls, standalone = false }) {
    const ref = useRef(null);
    const [mode, setMode] = useState(standalone ? 'photo' : 'label');
    useLayoutEffect(() => {
      if (standalone) return;
      const preview = ref.current?.closest('[data-rich-text-preview]');
      if (!preview) return setMode('label');
      // Like the site, only links alone in their paragraph become photos; one in a sentence or a list stays a link.
      let block = ref.current;
      while (block.parentElement !== preview) block = block.parentElement;
      const rest = block.cloneNode(true);
      rest.querySelectorAll('[data-component-key]').forEach((c) => c.remove());
      setMode(block.tagName === 'P' && !rest.textContent.trim() ? 'photo' : 'link');
    }, [standalone]);

    if (mode === 'photo') {
      const items = urls.map((url) => h(Photo, { key: url, url, id: photoId(url), cropped: urls.length > 1 }));
      return h('span', { ref, className: 'photo-block' }, items.length === 1 ? items[0] : h('div', { className: 'photo-row' }, items));
    }
    if (mode === 'link') {
      return h('span', { ref }, urls.map((url) => h('a', { key: url, href: url }, url)));
    }
    const label = urls.length > 1 ? `📷 ${urls.length} Flickr-foto's naast elkaar` : `📷 Flickr-foto ${photoId(urls[0]) ?? ''}`;
    return h('span', { ref }, label);
  }

  window.flickrPreview = {
    /** The preview of Flickr URLs (empty entries are skipped). */
    photos: (urls, { standalone = false } = {}) => {
      const list = urls.map((url) => url?.trim()).filter(Boolean);
      return h(Photos, { key: list.join(' '), urls: list, standalone });
    },
  };

  const dateOf = (value) => {
    if (!value) return undefined;
    const date = value instanceof Date ? value : new Date(String(value).slice(0, 10));
    return Number.isNaN(date.getTime()) ? undefined : date;
  };
  const dayOfTrip = (date) => Math.floor((date.getTime() - new Date(TRIP_START).getTime()) / DAY_MS) + 1;
  const longDate = (start, end) =>
    new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).formatRange(
      start,
      end && end > start ? end : start,
    );

  function PostPreview({ entry, widgetFor }) {
    const get = (name) => entry.getIn(['data', name]);
    const date = dateOf(get('date'));
    const endDate = dateOf(get('endDate'));
    const facts = (get('facts')?.toJS?.() ?? []).filter((f) => f?.label || f?.value);
    const cover = get('cover');
    const day = date && (endDate > date ? `${dayOfTrip(date)}–${dayOfTrip(endDate)}` : String(dayOfTrip(date)));

    return h(
      'main',
      {},
      cover && h('div', { className: 'cover' }, window.flickrPreview.photos([cover], { standalone: true })),
      h(
        'header',
        { className: cover ? 'head' : 'head no-cover' },
        h(
          'div',
          { className: 'where' },
          h(
            'p',
            {},
            h('strong', {}, get('place') || 'Plaats'),
            date && h('span', {}, `Dag ${day} van ±${TRIP_DAYS} · ${longDate(date, endDate)}`),
          ),
          get('draft') && h('span', { className: 'draft' }, 'Concept'),
        ),
        h('h1', {}, get('title') || 'Titel'),
        // The site sets the opening paragraph of the text under the title (preview.css shows only that one here).
        h('div', { className: 'lead' }, widgetFor('body')),
        facts.length > 0 &&
          h(
            'dl',
            { className: 'facts' },
            facts.map((f, i) => h('div', { key: i }, h('dt', {}, f.label), h('dd', {}, f.value))),
          ),
      ),
      h('div', { className: 'paper' }, h('article', { className: 'body' }, widgetFor('body'))),
    );
  }

  CMS.registerPreviewTemplate('posts', PostPreview);
  CMS.registerPreviewStyle('preview.css', { collection: 'posts' });
})();
