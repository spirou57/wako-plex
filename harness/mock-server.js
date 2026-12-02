// Fake Plex Media Server + static hosting for the harness and the built add-on.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const TOKEN = 'server-token';
const log = [];

const movies = [
  {
    ratingKey: '10', title: 'Inception', year: 2010, viewOffset: 2723000,
    Guid: [{ id: 'imdb://tt1375666' }, { id: 'tmdb://27205' }],
    Media: [
      { videoResolution: '1080', videoCodec: 'hevc', Part: [{ key: '/library/parts/11/111/file.mkv', size: 4.2 * 1024 ** 3 }] },
      { videoResolution: '4k', videoCodec: 'hevc', Part: [{ key: '/library/parts/12/112/file.mkv', size: 18 * 1024 ** 3 }] },
    ],
  },
  // Library in French: wako gives "The Godfather", Plex has "Le Parrain" -> found through the id fallback
  {
    ratingKey: '20', title: 'Le Parrain', year: 1972,
    Guid: [{ id: 'imdb://tt0068646' }],
    Media: [{ videoResolution: '1080', videoCodec: 'h264', Part: [{ key: '/library/parts/21/211/file.mp4', size: 9 * 1024 ** 3 }] }],
  },
  // Same title as nothing in particular; a remake with a different id must not match
  { ratingKey: '30', title: 'Absent', year: 2020, Guid: [{ id: 'imdb://tt9999999' }], Media: [{ Part: [{ key: '/library/parts/31/311/file.mkv' }] }] },
];
const shows = [{ ratingKey: '100', title: 'Breaking Bad', year: 2008, Guid: [{ id: 'tvdb://81189' }, { id: 'imdb://tt0903747' }] }];
const episodes = [
  { ratingKey: '101', title: 'Bit by a Dead Bee', parentIndex: 2, index: 3, Media: [{ videoResolution: '720', videoCodec: 'h264', Part: [{ key: '/library/parts/101/1/file.mkv', size: 1.1 * 1024 ** 3 }] }] },
  { ratingKey: '102', title: 'Down', parentIndex: 2, index: 4, Media: [{ Part: [{ key: '/library/parts/102/1/file.mkv' }] }] },
];

function json(res, body) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p === '/__log') return json(res, log);

    // static files
    if (p.startsWith('/addon/')) {
      const file = path.join(ROOT, '..', process.env.ADDON_DIR || 'dist', p.slice('/addon/'.length));
      return fs.existsSync(file) ? res.end(fs.readFileSync(file)) : (res.writeHead(404), res.end());
    }
    if (!p.startsWith('/library') && p !== '/identity') {
      const file = path.join(ROOT, 'www', 'browser', p === '/' ? 'index.html' : p);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
        res.writeHead(200, { 'Content-Type': type });
        return res.end(fs.readFileSync(file));
      }
      res.writeHead(404);
      return res.end();
    }

    // Plex API
    log.push(req.method + ' ' + req.url);
    if (req.headers['x-plex-token'] !== TOKEN) {
      res.writeHead(401);
      return res.end();
    }
    if (p === '/identity') return json(res, { MediaContainer: { machineIdentifier: 'srv1' } });
    if (p === '/library/sections')
      return json(res, { MediaContainer: { Directory: [{ key: '1', type: 'movie', title: 'Films' }, { key: '2', type: 'show', title: 'Séries' }] } });
    const all = p.match(/^\/library\/sections\/(\d)\/all$/);
    if (all) {
      const list = all[1] === '1' ? movies : shows;
      const title = (url.searchParams.get('title') || '').toLowerCase();
      return json(res, { MediaContainer: { Metadata: list.filter((m) => m.title.toLowerCase().includes(title)) } });
    }
    if (p === '/library/metadata/100/allLeaves') return json(res, { MediaContainer: { Metadata: episodes } });
    res.writeHead(404);
    res.end();
  })
  .listen(8099, () => console.log('mock on 8099'));
