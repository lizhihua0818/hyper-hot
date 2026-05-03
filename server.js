const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const CACHE_TTL = parseInt(process.env.CACHE_TTL, 10) || 5 * 60 * 1000;

// --------------- cache & lock ---------------
// CACHE_TTL moved above, configurable via env
const cache = new Map();
const pending = new Map();

// --------------- shared fetch (zero-dependency, Node 16+ compatible) ---------------
const https = require('https');
const http = require('http');

function randomBuvid() {
  const hex = Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return hex + 'infoc';
}

function fetchJSON(rawUrl, opts = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(rawUrl);
    const mod = parsed.protocol === 'https:' ? https : http;
    const timeout = opts.timeout || 8000;

    const req = mod.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'GET',
        timeout,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Accept: 'application/json',
          ...(opts.headers || {}),
        },
      },
      (res) => {
        // follow redirects
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          return fetchJSON(res.headers.location, opts)
            .then(resolve)
            .catch(reject);
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`HTTP ${res.statusCode}`));
        }

        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString()));
          } catch (err) {
            reject(err);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.on('error', reject);
    req.end();
  });
}

// --------------- hyper-hot sources ---------------
const SOURCES = {
  weibo: {
    name: '微博热搜',
    icon: '🔥',
    color: '#e8392b',
    async fetch() {
      const json = await fetchJSON('https://uapis.cn/api/v1/misc/hotboard?type=weibo');
      return (json.list || []).map((item) => ({
        title: item.title,
        heat: item.hot_value || '',
        url: item.url || `https://s.weibo.com/weibo?q=${encodeURIComponent(item.title)}`,
      }));
    },
  },
  baidu: {
    name: '百度热搜',
    icon: '📰',
    color: '#2932e1',
    async fetch() {
      const json = await fetchJSON('https://top.baidu.com/api/board?tab=realtime', {
        headers: { Referer: 'https://top.baidu.com/' },
      });
      const cards = json.data?.cards || [];
      const items = [];
      for (const card of cards) {
        if (card.component === 'hotList') {
          for (const item of card.content || []) {
            items.push({
              title: item.query || item.word,
              heat: item.hotScore || '',
              url: item.url || `https://www.baidu.com/s?wd=${encodeURIComponent(item.query || item.word)}`,
            });
          }
        }
      }
      return items;
    },
  },
  zhihu: {
    name: '知乎热榜',
    icon: '💡',
    color: '#0066ff',
    async fetch() {
      const json = await fetchJSON('https://uapis.cn/api/v1/misc/hotboard?type=zhihu');
      return (json.list || []).map((item) => ({
        title: item.title,
        heat: item.hot_value || '',
        url: item.url || `https://www.zhihu.com/search?q=${encodeURIComponent(item.title)}`,
      }));
    },
  },
  bilibili: {
    name: 'B站热搜',
    icon: '🎬',
    color: '#fb7299',
    async fetch() {
      // B站 API 需要 Cookie 和 Referer 绕过风控，否则返回 -352
      const json = await fetchJSON(
        'https://api.bilibili.com/x/web-interface/ranking/v2?rid=0',
        {
          headers: {
            Referer: 'https://www.bilibili.com/v/popular/rank/all',
            Cookie: 'buvid3=' + randomBuvid(),
          },
        }
      );
      return (json.data?.list || []).map((item) => ({
        title: item.title,
        heat: item.stat?.view || 0,
        url: `https://www.bilibili.com/video/${item.bvid || ''}`,
      }));
    },
  },
  douyin: {
    name: '抖音热搜',
    icon: '🎵',
    color: '#111111',
    async fetch() {
      const json = await fetchJSON('https://uapis.cn/api/v1/misc/hotboard?type=douyin');
      return (json.list || []).map((item) => ({
        title: item.title,
        heat: item.hot_value || '',
        url: item.url || `https://www.douyin.com/search/${encodeURIComponent(item.title)}`,
      }));
    },
  },
  toutiao: {
    name: '头条热搜',
    icon: '📡',
    color: '#e14537',
    async fetch() {
      const json = await fetchJSON('https://uapis.cn/api/v1/misc/hotboard?type=toutiao');
      return (json.list || []).map((item) => ({
        title: item.title,
        heat: item.hot_value || '',
        url: item.url || `https://so.toutiao.com/search?keyword=${encodeURIComponent(item.title)}`,
      }));
    },
  },
};

// --------------- get hyper-hot with cache + lock ---------------
async function getHyperHot(sourceKey) {
  const source = SOURCES[sourceKey];
  if (!source) throw new Error(`Unknown source: ${sourceKey}`);

  const cached = cache.get(sourceKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    console.log(`[${sourceKey}] cache hit`);
    return cached.data;
  }

  if (pending.has(sourceKey)) {
    console.log(`[${sourceKey}] waiting on in-flight request`);
    return pending.get(sourceKey);
  }

  const promise = source
    .fetch()
    .then((data) => {
      cache.set(sourceKey, { data, ts: Date.now() });
      pending.delete(sourceKey);
      console.log(`[${sourceKey}] fetched ${data.length} items`);
      return data;
    })
    .catch((err) => {
      pending.delete(sourceKey);
      console.error(`[${sourceKey}] fetch error: ${err.message}`);
      const stale = cache.get(sourceKey);
      if (stale) {
        console.log(`[${sourceKey}] serving stale cache`);
        return stale.data;
      }
      throw err;
    });

  pending.set(sourceKey, promise);
  return promise;
}

// --------------- routes ---------------
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/sources', (_req, res) => {
  const list = Object.entries(SOURCES).map(([key, val]) => ({
    key,
    name: val.name,
    icon: val.icon,
    color: val.color,
  }));
  res.json(list);
});

app.get('/api/hyper-hot/:source', async (req, res) => {
  const { source } = req.params;
  if (!SOURCES[source]) {
    return res.status(404).json({ error: 'Unknown source', source });
  }
  try {
    const data = await getHyperHot(source);
    res.json({
      source,
      name: SOURCES[source].name,
      icon: SOURCES[source].icon,
      color: SOURCES[source].color,
      updated: new Date().toISOString(),
      count: data.length,
      items: data.slice(0, 50),
    });
  } catch (err) {
    res.status(502).json({ error: err.message, source });
  }
});

app.get('/api/hyper-hot', async (_req, res) => {
  const keys = Object.keys(SOURCES);
  const results = await Promise.allSettled(
    keys.map((key) =>
      getHyperHot(key).then((items) => ({
        source: key,
        name: SOURCES[key].name,
        icon: SOURCES[key].icon,
        color: SOURCES[key].color,
        updated: new Date().toISOString(),
        count: items.length,
        items: items.slice(0, 50),
      }))
    )
  );
  const data = results.map((r) =>
    r.status === 'fulfilled' ? r.value : { error: r.reason.message }
  );
  res.json(data);
});

// --------------- start ---------------
app.listen(PORT, () => {
  console.log(`热搜资讯服务已启动: http://localhost:${PORT}`);
  console.log(`数据源: ${Object.keys(SOURCES).join(', ')}`);
  console.log(`缓存时间: ${CACHE_TTL / 1000}秒`);
});
