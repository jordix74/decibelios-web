const fs = require('fs');
const path = require('path');

global.window = {};
require('../config.js');

const SUPABASE_URL = window.DECIBELIOS_CONFIG.SUPABASE_URL;
const SUPABASE_KEY = window.DECIBELIOS_CONFIG.SUPABASE_KEY;
const BASE_URL = 'https://' + 'jordix74.github.io/decibelios-web';

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

(async () => {
  let allDiscos = [];
  let from = 0;
  const step = 1000;

  const cols = 'id,created_at,artista,titulo,portada,sello,formato_fisico,pais,anio,generos,estilos,tracklist';

  while (true) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/discos?select=${cols}&order=id.desc`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Range: `${from}-${from + step - 1}`
      }
    });

    if (!res.ok) {
      console.error('Error consultando Supabase:', res.status, await res.text());
      process.exit(1);
    }

    const batch = await res.json();
    allDiscos = allDiscos.concat(batch);
    if (batch.length < step) break;
    from += step;
  }

  const discoTemplate = fs.readFileSync(path.join(__dirname, '..', 'disco.html'), 'utf8');

  const outDir = path.join(__dirname, '..', 'disco');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const validIds = new Set(allDiscos.map(d => `${d.id}.html`));
  for (const existingFile of fs.readdirSync(outDir)) {
    if (existingFile.endsWith('.html') && !validIds.has(existingFile)) {
      fs.unlinkSync(path.join(outDir, existingFile));
    }
  }

  const hoy = new Date().toISOString().split('T')[0];
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<urlset xmlns="http://` + `www.sitemaps.org/schemas/sitemap/0.9">\n`;
  xml += `  <url><loc>${BASE_URL}/</loc><lastmod>${hoy}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>\n`;
  xml += `  <url><loc>${BASE_URL}/paginas.html?v=estadisticas</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>\n`;
  xml += `  <url><loc>${BASE_URL}/paginas.html?v=tutorial</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>\n`;
  xml += `  <url><loc>${BASE_URL}/paginas.html?v=acerca</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>\n`;

  for (const d of allDiscos) {
    const fecha = d.created_at ? String(d.created_at).split('T')[0] : hoy;
    const pageUrl = `${BASE_URL}/disco/${d.id}.html`;
    xml += `  <url><loc>${escXml(pageUrl)}</loc><lastmod>${fecha}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n`;

    const selloClean = (d.sello || '').split(' - ')[0].trim();
    const extraBits = [d.anio, selloClean].filter(Boolean).join(', ');
    const seoTitle = `${d.artista || ''} - ${d.titulo || ''}${extraBits ? ' (' + extraBits + ')' : ''} — DECIBELIOS`;
    const fmtInfo = [d.formato_fisico, d.pais, d.estilos || d.generos].filter(Boolean).join(' • ');
    const descText = `${d.artista || ''} - ${d.titulo || ''}${d.sello ? ' (' + d.sello + ')' : ''}${d.anio ? ', ' + d.anio : ''}.${fmtInfo ? ' ' + fmtInfo + '.' : ''} Consulta la ficha técnica, tracklist y muestras de audio en DECIBELIOS.`;
    let rawCover = (d.portada || '').trim();
    if (rawCover && !/^https?:\/\//i.test(rawCover)) {
      rawCover = `${BASE_URL}/${rawCover.replace(/^\/+/, '')}`;
    }
    const coverUrl = rawCover || `${BASE_URL}/favicon.png`;


    const trackLines = (d.tracklist || '')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);

    const tracksSchema = trackLines.map((line, idx) => {
      const parts = line.split('|').map(x => x.trim());
      const tName = parts[1] || parts[0] || `Pista ${idx + 1}`;
      const tDur = parts[2] || '';
      const item = { '@type': 'MusicRecording', position: idx + 1, name: tName };
      const dm = tDur.match(/^(\d{1,2}):(\d{2})$/);
      if (dm) item.duration = `PT${Number(dm[1])}M${Number(dm[2])}S`;
      return item;
    });

    const albumSchema = {
      '@context': 'https://schema.org',
      '@type': 'MusicAlbum',
      name: d.titulo || '',
      url: pageUrl,
      image: coverUrl,
      description: descText,
      byArtist: { '@type': 'MusicGroup', name: d.artista || '' }
    };
    if (d.anio) albumSchema.datePublished = String(d.anio);
    if (selloClean) albumSchema.recordLabel = { '@type': 'Organization', name: selloClean };
    if (tracksSchema.length) {
      albumSchema.numTracks = tracksSchema.length;
      albumSchema.track = tracksSchema;
    }

    let html = discoTemplate;

  const headInject = `<title>${escHtml(seoTitle)}</title>
  <meta name="description" content="${escHtml(descText)}">
  <link rel="canonical" href="${escHtml(pageUrl)}">
  <meta property="og:url" content="${escHtml(pageUrl)}">
  <meta property="og:title" content="${escHtml(seoTitle)}">
  <meta property="og:description" content="${escHtml(descText)}">
  <meta property="og:image" content="${escHtml(coverUrl)}">
  <meta property="og:image:secure_url" content="${escHtml(coverUrl)}">
  <meta property="og:image:alt" content="${escHtml(seoTitle)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escHtml(seoTitle)}">
  <meta name="twitter:description" content="${escHtml(descText)}">
  <meta name="twitter:image" content="${escHtml(coverUrl)}">
  <script>window.DCG_STATIC_DISCO_ID = ${Number(d.id)};</script>
  <script id="dcg-jsonld-album" type="application/ld+json">${JSON.stringify(albumSchema)}</script>`;

    html = html
      .replace('<head>', '<head>\n  <base href="../">')
      .replace(/<title>[\s\S]*?<\/title>/i, '')
      .replace(/<meta\s+name="description"[^>]*>/i, '')
      .replace(/<meta\s+property="og:title"[^>]*>/i, '')
      .replace(/<meta\s+property="og:description"[^>]*>/i, '')
      .replace(/<meta\s+property="og:image"[^>]*>/i, '')
      .replace('<meta name="viewport" content="width=device-width, initial-scale=1.0">', `<meta name="viewport" content="width=device-width, initial-scale=1.0">\n  ${headInject}`);


    const trackListStaticHtml = trackLines.length
      ? `<ul>${trackLines.map(l => `<li>${escHtml(l.replace(/\|/g, ' - '))}</li>`).join('')}</ul>`
      : '';
      const staticFallback = `<main id="dcg-disco-mount" style="min-height:480px;">
      <article class="dcg-fa-sheet" style="display:none;">
        <h1>${escHtml(d.artista || '')} - ${escHtml(d.titulo || '')}</h1>
        <p>${escHtml(descText)}</p>
        ${trackListStaticHtml}
      </article>
    </main>`;

    html = html.replace('<main id="dcg-disco-mount" style="min-height:480px;"></main>', staticFallback);

    fs.writeFileSync(path.join(outDir, `${d.id}.html`), html, 'utf8');
  }

  xml += `</urlset>\n`;
  fs.writeFileSync(path.join(__dirname, '..', 'sitemap.xml'), xml, 'utf8');
  console.log(`SEO generado con éxito: ${allDiscos.length} fichas estáticas en /disco/ y sitemap.xml actualizado.`);
})();
