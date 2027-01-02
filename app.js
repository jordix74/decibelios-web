/* =========================================================
   DECIBELIOS - NÚCLEO CENTRAL (app.js)
   ========================================================= */
window.DCG = (function() {
  const cfg = window.DECIBELIOS_CONFIG || {};
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

  let currentUser = null;
  let currentProfile = null;
  let unreadPMs = 0;
  let notificationsList = [];
  let unreadNotifsCount = 0;
  let chatMessages = [];
  let chatUnread = 0;
  let chatOpen = localStorage.getItem('dcg_chat_open') === '1';
  let chatChannel = null;
  let chatSoundEnabled = localStorage.getItem('dcg_chat_sound') !== '0';

  async function loadNotifications() {
    if (!currentUser) return;
    try {
      const [{ data: myDiscos }, { data: myComms }] = await Promise.all([
        sb.from('discos').select('id, artista, titulo').eq('user_id', currentUser.id),
        sb.from('comments').select('id, disco_id').eq('user_id', currentUser.id)
      ]);

      const discoMap = {};
      (myDiscos || []).forEach(d => { discoMap[d.id] = `${d.artista} - ${d.titulo}`; });
      const discoIds = Object.keys(discoMap).map(Number);

      const commDiscoMap = {};
      (myComms || []).forEach(c => { commDiscoMap[c.id] = c.disco_id; });
      const commIds = Object.keys(commDiscoMap).map(Number);

      const items = [];
      const seenKeys = JSON.parse(localStorage.getItem('dcg_seen_notifs_' + currentUser.id) || '[]');
      const seenSet = new Set(seenKeys);
      const delKeys = JSON.parse(localStorage.getItem('dcg_del_notifs_' + currentUser.id) || '[]');
      const delSet = new Set(delKeys);

      if (discoIds.length) {
        const [{ data: newComms }, { data: newLikes }] = await Promise.all([
          sb.from('comments')
            .select('id, disco_id, user_id, created_at, profiles:user_id(username, avatar_url)')
            .in('disco_id', discoIds)
            .neq('user_id', currentUser.id)
            .order('id', { ascending: false })
            .limit(15),
          sb.from('likes')
            .select('id, disco_id, user_id, profiles:user_id(username, avatar_url)')
            .in('disco_id', discoIds)
            .neq('user_id', currentUser.id)
            .order('id', { ascending: false })
            .limit(15)
        ]);

        (newComms || []).forEach(c => {
          const key = 'c_' + c.id;
          items.push({
            key,
            sortId: Number(c.id) || 0,
            discoId: c.disco_id,
            icon: '💬',
            username: c.profiles?.username || 'Alguien',
            avatarUrl: c.profiles?.avatar_url || '',
            text: `<strong>${esc(c.profiles?.username || 'Alguien')}</strong> comentó en <strong>${esc(discoMap[c.disco_id] || 'tu disco')}</strong>`,
            date: c.created_at ? formatDate(c.created_at) : 'Reciente',
            unread: !seenSet.has(key)
          });
        });

        (newLikes || []).forEach(l => {
          const key = 'l_' + l.id;
          items.push({
            key,
            sortId: Number(l.id) || 0,
            discoId: l.disco_id,
            icon: '👍',
            username: l.profiles?.username || 'Alguien',
            avatarUrl: l.profiles?.avatar_url || '',
            text: `A <strong>${esc(l.profiles?.username || 'Alguien')}</strong> le gusta <strong>${esc(discoMap[l.disco_id] || 'tu disco')}</strong>`,
            date: 'Me gusta en ficha',
            unread: !seenSet.has(key)
          });
        });
      }
      if (commIds.length) {
        const { data: cLikes } = await sb.from('comment_likes')
          .select('id, comment_id, user_id, profiles:user_id(username, avatar_url)')
          .in('comment_id', commIds)
          .neq('user_id', currentUser.id)
          .order('id', { ascending: false })
          .limit(10);

        (cLikes || []).forEach(cl => {
          const key = 'cl_' + cl.id;
          const dId = commDiscoMap[cl.comment_id];
          items.push({
            key,
            sortId: Number(cl.id) || 0,
            discoId: dId,
            icon: '❤️',
            username: cl.profiles?.username || 'Alguien',
            avatarUrl: cl.profiles?.avatar_url || '',
            text: `A <strong>${esc(cl.profiles?.username || 'Alguien')}</strong> le gustó tu comentario`,
            date: 'Me gusta en comentario',
            unread: !seenSet.has(key)
          });
        });
      }

      if (currentProfile && currentProfile.role === 'admin') {
        const { data: newUsers } = await sb.from('profiles')
          .select('id, username, avatar_url, created_at')
          .neq('id', currentUser.id)
          .order('created_at', { ascending: false })
          .limit(10);

        (newUsers || []).forEach(u => {
          const key = 'u_' + u.id;
          items.push({
            key,
            sortId: new Date(u.created_at || 0).getTime(),
            href: 'paginas.html?v=admin',
            icon: '🆕',
            username: u.username || 'Nuevo miembro',
            avatarUrl: u.avatar_url || '',
            text: `Nuevo miembro registrado: <strong>${esc(u.username)}</strong>`,
            date: u.created_at ? formatDate(u.created_at) : 'Nuevo registro',
            unread: !seenSet.has(key)
          });
        });
      }

      if (currentProfile && currentProfile.username) {
        const myNick = currentProfile.username;
        const { data: mentionComms } = await sb.from('comments')
          .select('id, disco_id, user_id, body, created_at, profiles:user_id(username, avatar_url), discos:disco_id(artista, titulo)')
          .neq('user_id', currentUser.id)
          .ilike('body', `%@${myNick}%`)
          .order('id', { ascending: false })
          .limit(15);

        const mentionRegex = new RegExp(`@${myNick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zA-Z0-9_.-])`, 'i');
        (mentionComms || []).forEach(mc => {
          if (!mentionRegex.test(mc.body || '')) return;
          const key = 'm_' + mc.id;
          const discoTitle = mc.discos ? `${mc.discos.artista} - ${mc.discos.titulo}` : 'una ficha';
          items.push({
            key,
            sortId: Number(mc.id) || 0,
            discoId: mc.disco_id,
            icon: '📣',
            username: mc.profiles?.username || 'Alguien',
            avatarUrl: mc.profiles?.avatar_url || '',
            text: `<strong>${esc(mc.profiles?.username || 'Alguien')}</strong> te mencionó en <strong>${esc(discoTitle)}</strong>`,
            date: mc.created_at ? formatDate(mc.created_at) : 'Reciente',
            unread: !seenSet.has(key)
          });
        });
      }

   const { data: doneReqs } = await sb.from('peticiones')
        .select('id, artista, titulo, disco_id, user_id, votos, created_at, uploader:completado_por(username, avatar_url)')
        .eq('estado', 'completada')
        .not('disco_id', 'is', null)
        .order('id', { ascending: false })
        .limit(20);

      (doneReqs || []).forEach(req => {
        const votosArr = Array.isArray(req.votos) ? req.votos : [];
        const meInteresa = req.user_id === currentUser.id || votosArr.includes(currentUser.id);
        if (!meInteresa) return;
        const key = 'req_' + req.id;
        const quien = req.uploader?.username || 'La comunidad';
        items.push({
          key,
          sortId: Number(req.id) * 100000,
          discoId: req.disco_id,
          icon: '🎉',
          username: quien,
          avatarUrl: req.uploader?.avatar_url || '',
          text: `¡Tu petición <strong>${esc(req.artista)} - ${esc(req.titulo)}</strong> ya ha sido subida por <strong>${esc(quien)}</strong>!`,
          date: 'Petición completada',
          unread: !seenSet.has(key)
        });
      });

     if (currentProfile && (currentProfile.role === 'admin' || currentProfile.role === 'mod')) {
        const { data: pendMejoras } = await sb.from('mejoras_calidad')
          .select('id, disco_id, user_id, formato, creado_en')
          .eq('estado', 'pendiente')
          .order('id', { ascending: false })
          .limit(15);

        (pendMejoras || []).forEach(m => {
          const key = 'mej_pend_' + m.id;
          items.push({
            key,
            sortId: Number(m.id) * 100000 + 50000,
            href: 'paginas.html?v=admin',
            icon: '⬆️',
            username: 'Colaborador',
            avatarUrl: '',
            text: `Nueva mejora pendiente en formato <strong>${esc(m.formato)}</strong> (Disco #${m.disco_id})`,
            date: m.creado_en ? formatDate(m.creado_en) : 'Pendiente de validar',
            unread: !seenSet.has(key)
          });
        });
      }

      const { data: okMejoras } = await sb.from('mejoras_calidad')
        .select('id, disco_id, formato, revisado_en, discos:disco_id(artista, titulo)')
        .eq('user_id', currentUser.id)
        .eq('estado', 'aprobada')
        .order('id', { ascending: false })
        .limit(15);

      (okMejoras || []).forEach(m => {
        const key = 'mej_ok_' + m.id;
        const dName = m.discos ? `${m.discos.artista} - ${m.discos.titulo}` : `Disco #${m.disco_id}`;
        items.push({
          key,
          sortId: Number(m.id) * 100000,
          discoId: m.disco_id,
          icon: '🎉',
          username: 'DECIBELIOS',
          avatarUrl: '',
          text: `¡Tu mejora <strong>${esc(m.formato)}</strong> en <strong>${esc(dName)}</strong> ha sido validada! (<strong>+1 descarga</strong> añadida)`,
          date: m.revisado_en ? formatDate(m.revisado_en) : 'Validada',
          unread: !seenSet.has(key)
        });
      });

      const visibleItems = items.filter(i => !delSet.has(i.key));
      visibleItems.sort((a, b) => (b.unread - a.unread) || (b.sortId - a.sortId));
      notificationsList = visibleItems.slice(0, 20);
      unreadNotifsCount = notificationsList.filter(i => i.unread).length;
    } catch (e) {}
  }

  function toggleNotifDropdown(ev) {
    if (ev) ev.stopPropagation();
    let box = document.getElementById('dcg-notif-dropdown');
    if (box) { box.remove(); return; }

    if (currentUser && notificationsList.length) {
      try {
        const prev = JSON.parse(localStorage.getItem('dcg_seen_notifs_' + currentUser.id) || '[]');
        const merged = [...new Set([...prev, ...notificationsList.map(n => n.key)])].slice(-100);
        localStorage.setItem('dcg_seen_notifs_' + currentUser.id, JSON.stringify(merged));
      } catch (e) {}
      notificationsList.forEach(n => { n.unread = false; });
      unreadNotifsCount = 0;
      const badge = document.getElementById('dcg-notif-badge');
      if (badge) badge.remove();
    }

    box = document.createElement('div');
    box.id = 'dcg-notif-dropdown';
    box.style.cssText = 'position:fixed;top:44px;right:16px;width:345px;max-width:92vw;background:#ffffff;border:1px solid #d4d4d8;border-radius:6px;box-shadow:0 10px 28px rgba(0,0,0,0.22);z-index:99999;overflow:hidden;color:#18181b;font-size:12px;';

    const rowsHtml = notificationsList.length
      ? notificationsList.map(n => {
          const avHtml = n.avatarUrl
            ? `<img src="${esc(n.avatarUrl)}" alt="" style="width:32px;height:32px;border-radius:50%;object-fit:cover;border:1px solid #cbd5e1;">`
            : `<div style="width:32px;height:32px;border-radius:50%;background:#18181b;color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;">${esc((n.username || 'U').charAt(0).toUpperCase())}</div>`;
          return `
            <div data-notif-key="${esc(n.key)}" style="display:flex;align-items:center;border-bottom:1px solid #f1f5f9;background:#ffffff;" onmouseover="this.style.background='#fefce8'" onmouseout="this.style.background='#ffffff'">
              <a href="${n.href || ('disco.html?id=' + n.discoId)}" style="display:flex;gap:10px;align-items:center;padding:9px 8px 9px 12px;text-decoration:none;color:#18181b;flex:1;min-width:0;">
                <div style="position:relative;flex-shrink:0;">
                  ${avHtml}
                  <span style="position:absolute;bottom:-2px;right:-3px;background:#fff;border-radius:50%;font-size:11px;line-height:1;padding:1px;box-shadow:0 1px 2px rgba(0,0,0,0.25);">${n.icon}</span>
                </div>
                <div style="flex:1;min-width:0;line-height:1.35;">
                  <div>${n.text}</div>
                  <div style="font-size:10.5px;color:#71717a;margin-top:2px;">${n.date}</div>
                </div>
              </a>
              <button type="button" onclick="DCG.dismissNotif(event, '${esc(n.key)}')" title="Eliminar notificación" style="background:none;border:none;color:#a1a1aa;font-size:13px;font-weight:800;padding:8px 11px;cursor:pointer;flex-shrink:0;" onmouseover="this.style.color='#dc2626'" onmouseout="this.style.color='#a1a1aa'">✕</button>
            </div>
          `;
        }).join('')
      : '<div style="padding:18px 12px;text-align:center;color:#71717a;">No tienes notificaciones recientes.</div>';

    box.innerHTML = `
      <div style="background:#18181b;color:#ffffff;padding:8px 12px;font-weight:800;font-size:11.5px;display:flex;justify-content:space-between;align-items:center;text-transform:uppercase;">
        <span>🔔 Notificaciones</span>
        <div style="display:flex;align-items:center;gap:10px;">
          ${notificationsList.length ? `<button type="button" onclick="DCG.dismissAllNotifs(event)" style="background:none;border:none;color:#fca5a5;font-size:10px;font-weight:800;cursor:pointer;text-transform:uppercase;">Limpiar</button>` : ''}
          <button type="button" onclick="document.getElementById('dcg-notif-dropdown')?.remove()" style="background:none;border:none;color:#a1a1aa;font-weight:800;cursor:pointer;">✕</button>
        </div>
      </div>
      <div id="dcg-notif-list" style="max-height:310px;overflow-y:auto;">${rowsHtml}</div>
    `;

    document.body.appendChild(box);
    setTimeout(() => {
      document.addEventListener('click', function closeDrop(e) {
        const el = document.getElementById('dcg-notif-dropdown');
        if (el && !el.contains(e.target)) {
          el.remove();
          document.removeEventListener('click', closeDrop);
        }
      });
    }, 10);
  }
  function dismissNotif(ev, key) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    if (!currentUser) return;
    try {
      const prev = JSON.parse(localStorage.getItem('dcg_del_notifs_' + currentUser.id) || '[]');
      const merged = [...new Set([...prev, key])].slice(-200);
      localStorage.setItem('dcg_del_notifs_' + currentUser.id, JSON.stringify(merged));
    } catch (e) {}
    notificationsList = notificationsList.filter(n => n.key !== key);
    const row = document.querySelector(`[data-notif-key="${key}"]`);
    if (row) row.remove();
    const listEl = document.getElementById('dcg-notif-list');
    if (listEl && !notificationsList.length) {
      listEl.innerHTML = '<div style="padding:18px 12px;text-align:center;color:#71717a;">No tienes notificaciones recientes.</div>';
    }
  }

  function dismissAllNotifs(ev) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    if (!currentUser || !notificationsList.length) return;
    try {
      const prev = JSON.parse(localStorage.getItem('dcg_del_notifs_' + currentUser.id) || '[]');
      const merged = [...new Set([...prev, ...notificationsList.map(n => n.key)])].slice(-200);
      localStorage.setItem('dcg_del_notifs_' + currentUser.id, JSON.stringify(merged));
    } catch (e) {}
    notificationsList = [];
    const listEl = document.getElementById('dcg-notif-list');
    if (listEl) {
      listEl.innerHTML = '<div style="padding:18px 12px;text-align:center;color:#71717a;">No tienes notificaciones recientes.</div>';
    }
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${d.getDate()} ${meses[d.getMonth()]} ${d.getFullYear()} • ${hh}:${mm}`;
  }

     function buscarLogoSello(nombreSello) {
    if (!nombreSello || !window.DCG_LOGOS_SELLOS) return '';
    const clean = nombreSello.split(' - ')[0].trim();
    return window.DCG_LOGOS_SELLOS[clean] || '';
  }

  function esComentarioValido(texto) {
    const clean = String(texto || '')
      .replace(/\[[^\]]+\]/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .trim();
    const validas = clean.split(/\s+/).filter(w => {
      return w.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/g, '').length >= 6;
    });
    return validas.length >= 2;
  }

   function renderRichText(raw) {
    let txt = esc(raw);
    txt = txt.replace(/\[quote=(?:&quot;|"|')?([^\]]+?)(?:&quot;|"|')?\]([\s\S]*?)\[\/quote\]\s*/gi, (_, author, body) => {
      return `<div class="dcg-quote-box" style="background:#eff6ff;border:1px solid #bfdbfe;border-left:4px solid #3b82f6;border-radius:4px;padding:7px 11px;margin:0 0 8px 0;font-size:12px;color:#1e3a8a;"><div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:#1d4ed8;margin-bottom:3px;">💬 ${author} escribió:</div><div style="font-style:italic;color:#1e40af;">${body.trim()}</div></div>`;
    });
    txt = txt.replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, (_, body) => {
      return `<div class="dcg-quote-box">${body.trim()}</div>`;
    });
    txt = txt.replace(/\[adm\]([\s\S]*?)\[\/adm\]/gi, (_, body) => {
      return `<div class="dcg-adm-box">🛡️ ADMINISTRACIÓN: ${body.trim()}</div>`;
    });
    txt = txt.replace(/\[mod\]([\s\S]*?)\[\/mod\]/gi, (_, body) => {
      return `<div class="dcg-mod-box">⚖️ MODERACIÓN: ${body.trim()}</div>`;
    });
    txt = txt.replace(/@([a-zA-Z0-9_.-]+)/g, '<strong style="color:#dc2626;">@$1</strong>');
    return txt.replace(/\n/g, '<br>');
  }

  function activarPantallaBan(motivo = 'Tu cuenta o dirección IP ha sido bloqueada por la administración.') {
    try { localStorage.setItem('dcg_device_banned', '1'); } catch (e) {}
    document.documentElement.innerHTML = `
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Acceso Denegado — DECIBELIOS</title>
      </head>
      <body style="margin:0;padding:24px;background:#ffffff;color:#111827;font-family:Arial,Helvetica,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;">
        <div style="max-width:460px;border:2px solid #dc2626;border-radius:8px;padding:28px 24px;box-shadow:0 10px 25px rgba(0,0,0,0.08);">
          <div style="font-size:44px;margin-bottom:10px;">⛔</div>
          <h1 style="margin:0 0 10px 0;font-size:20px;font-weight:900;color:#dc2626;text-transform:uppercase;letter-spacing:0.5px;">Acceso Prohibido</h1>
          <p style="margin:0 0 14px 0;font-size:13.5px;line-height:1.55;color:#374151;">${esc(motivo)}</p>
          <div style="font-size:11.5px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:12px;">
            <strong>DECIBELIOS</strong> — Sistema de seguridad y control de acceso.
          </div>
        </div>
      </body>
    `;
    throw new Error('Acceso bloqueado');
  }

  async function initSession() {
    const { data } = await sb.auth.getSession();
    currentUser = data?.session?.user || null;

    let ipCheck = { banned: false };
    try {
      const { data: rpcRes } = await sb.rpc('dcg_check_and_log_ip', {
        p_user_id: currentUser ? currentUser.id : null
      });
      if (rpcRes) ipCheck = rpcRes;
    } catch (e) {}

    if (ipCheck.banned) {
      if (currentUser) await sb.auth.signOut();
      activarPantallaBan('Tu dirección IP ha sido expulsada permanentemente de DECIBELIOS.');
    }

    if (currentUser) {
      let { data: prof } = await sb.from('profiles').select('*').eq('id', currentUser.id).maybeSingle();
      if (!prof) {
        const baseName = (currentUser.user_metadata?.username || currentUser.email.split('@')[0]).replace(/[^a-zA-Z0-9_.-]/g, '');
        const { data: created } = await sb.from('profiles').insert({
          id: currentUser.id,
          username: baseName || ('user_' + currentUser.id.slice(0, 6)),
          role: 'user'
        }).select().single();
        prof = created;
      }

      if (prof && prof.role === 'banned') {
        await sb.auth.signOut();
        activarPantallaBan('Tu cuenta y tu conexión han sido bloqueadas por la administración de DECIBELIOS.');
      }

      currentProfile = prof;

      const { count } = await sb
        .from('private_messages')
        .select('*', { count: 'exact', head: true })
        .eq('receiver_id', currentUser.id)
        .eq('is_read', false);
      unreadPMs = count || 0;
            loadNotifications().then(() => renderTopbar());
    } else {
      let guestId = localStorage.getItem('dcg_guest_sid');
      if (!guestId) {
        guestId = (window.crypto && crypto.randomUUID)
          ? crypto.randomUUID()
          : ('g_' + Math.random().toString(36).slice(2) + Date.now());
        localStorage.setItem('dcg_guest_sid', guestId);
      }
      await sb.rpc('registrar_y_contar_invitados', { p_session_id: guestId });
      setInterval(() => {
        if (!document.hidden && !currentUser) {
          sb.rpc('registrar_y_contar_invitados', { p_session_id: guestId }).then(() => {});
        }
      }, 120000);
    }
    renderTopbar();
    initChatbox();

    return { user: currentUser, profile: currentProfile };
  }
  function hideLoader() {
    const ld = document.getElementById('dcg-page-loader');
    if (ld && !ld.dataset.hiding) {
      ld.dataset.hiding = '1';
      setTimeout(() => {
        ld.classList.add('hidden');
        setTimeout(() => ld.remove(), 700);
      }, 350);
    }
  }

  function renderShell(activePage) {
    const path = window.location.pathname.toLowerCase();
    const isHomeOrDisco = path.endsWith('index.html') || path.endsWith('disco.html') || path.includes('/disco/') || path.endsWith('publicar.html') || path.endsWith('/');
    const isMainPage = path.endsWith('index.html') || path.endsWith('/') || path === '';

    if (isHomeOrDisco && !document.getElementById('dcg-page-loader') && !document.body.dataset.dcgLoaded) {
      const ld = document.createElement('div');
      ld.id = 'dcg-page-loader';
      ld.innerHTML = '<div class="dcg-vinyl-spinner"></div><div style="color:#ffffff;font-size:11px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;">DECIBELIOS</div>';
      document.body.appendChild(ld);
      setTimeout(hideLoader, 1800);
    }

    if (!document.getElementById('dcg-topbar')) {
      const top = document.createElement('div');
      top.id = 'dcg-topbar';
      top.className = 'dcg-topbar';
      document.body.prepend(top);
    }

       const eqHtml = isMainPage
      ? `<button type="button" class="dcg-radio-btn" id="dcg-btn-intro-audio" title="Escuchar Radio / Sintonía de Decibelios">
           <span class="dcg-play-tri">▶</span>
           <span class="dcg-eq"><span></span><span></span><span></span><span></span></span>
           <span class="dcg-radio-txt">RADIO</span>
         </button>`
      : '';

    const host = document.getElementById('dcg-shell-header');
    if (host) {
      host.innerHTML = `
        <header class="dcg-header">
          <div class="dcg-header-snow" id="dcg-snow-box"></div>
          <a href="index.html" class="dcg-logo-center">
            <img src="https://i.servimg.com/u/f95/20/56/28/23/decibe10.png" alt="DECIBELIOS" class="dcg-logo-img">
          </a>
        </header>
        <nav class="decibelios-nav">
          <button type="button" class="dcg-menu-toggle" onclick="this.parentElement.classList.toggle('open')" aria-label="Abrir menú">
            ☰ MENÚ
          </button>
        <div class="decibelios-nav-links">
            <a href="index.html" class="${activePage === 'inicio' ? 'active' : ''}">Inicio / Catálogo</a>
            <a href="paginas.html?v=estadisticas" class="${activePage === 'estadisticas' ? 'active' : ''}">Estadísticas</a>
            <a href="paginas.html?v=miembros" class="${activePage === 'miembros' ? 'active' : ''}">Miembros</a>
            <a href="${currentProfile ? 'paginas.html?v=perfil&u=' + encodeURIComponent(currentProfile.username) : '#'}" 
               onclick="${currentProfile ? '' : 'event.preventDefault();DCG.openAuthModal(\'login\');'}" 
               class="${activePage === 'perfil' ? 'active' : ''}">Perfil</a>
            <div class="dcg-nav-dropdown ${activePage === 'peticiones' || activePage === 'tutorial' || activePage === 'acerca' ? 'active-parent' : ''}">
              <button type="button" class="dcg-nav-dropbtn" onclick="this.parentElement.classList.toggle('open')">
                +MÁS <span style="font-size:9px;margin-left:3px;">▾</span>
              </button>
              <div class="dcg-nav-submenu">
                <a href="peticiones.html" class="${activePage === 'peticiones' ? 'active' : ''}">Peticiones</a>
                <a href="paginas.html?v=tutorial" class="${activePage === 'tutorial' ? 'active' : ''}">Tutorial</a>
                <a href="paginas.html?v=acerca" class="${activePage === 'acerca' ? 'active' : ''}">Acerca de</a>
              </div>
            </div>
          </div>

          <div class="dcg-nav-actions" style="display:flex;align-items:center;gap:8px;margin-left:auto;">
            ${eqHtml}
            <a href="publicar.html" style="color:#ffffff;font-size:11px;font-weight:800;padding:4px 12px;background:#16a34a;border-radius:3px;letter-spacing:0.4px;text-transform:uppercase;text-decoration:none;" onmouseover="this.style.background='#15803d'" onmouseout="this.style.background='#16a34a'">+ Publicar Disco</a>
            <div id="dcg-total-counter" style="color:#18181b;font-size:13px;font-weight:800;padding:4px 11px;margin-right:8px;background:#f8fafc;border:1px solid #d4d4d8;border-radius:4px;display:none;align-items:center;gap:5px;box-shadow:inset 0 1px 0 #ffffff;">📊 Total Discos: <span style="color:#dc2626;font-weight:900;">0</span></div>
          </div>
        </nav>
      `;
      iniciarDestellosCabecera();
      iniciarSintoniaRadio();
    }

    if (!document.getElementById('dcg-footer-box')) {
      const ft = document.createElement('footer');
      ft.id = 'dcg-footer-box';
      ft.className = 'dcg-footer';
      ft.innerHTML = `<strong>DECIBELIOS</strong> &copy; ${new Date().getFullYear()} — Comunidad de preservación sonora y coleccionismo musical.`;
      document.body.appendChild(ft);
    }

    if (!document.getElementById('dcg-scroll-top')) {
      const btnTop = document.createElement('button');
      btnTop.id = 'dcg-scroll-top';
      btnTop.type = 'button';
      btnTop.title = 'Subir arriba';
      btnTop.innerHTML = '▲';
      btnTop.style.cssText = 'position:fixed;bottom:22px;right:22px;width:40px;height:40px;border-radius:6px;background:#18181b;color:#ffffff;border:2px solid #dc2626;font-size:15px;font-weight:900;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.3);z-index:9998;display:none;align-items:center;justify-content:center;transition:transform 0.15s,background 0.15s;';
      btnTop.onmouseover = () => { btnTop.style.background = '#dc2626'; btnTop.style.transform = 'translateY(-2px)'; };
      btnTop.onmouseout = () => { btnTop.style.background = '#18181b'; btnTop.style.transform = 'translateY(0)'; };
      btnTop.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
      document.body.appendChild(btnTop);

      window.addEventListener('scroll', () => {
        btnTop.style.display = window.scrollY > 300 ? 'flex' : 'none';
      }, { passive: true });
    }
  }
  /* =========================================================
     CHATBOX EN TIEMPO REAL (24 HORAS + EMOJIS + SONIDO MENCIÓN)
     ========================================================= */
  function playMentionChime() {
    if (!chatSoundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    } catch (e) {}
  }

  function isMentionForMe(body) {
    const myNick = currentProfile?.username || '';
    if (!myNick || !body) return false;
    const rx = new RegExp(`@${myNick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zA-Z0-9_.-])`, 'i');
    return rx.test(body);
  }

  function toggleChatSound() {
    chatSoundEnabled = !chatSoundEnabled;
    localStorage.setItem('dcg_chat_sound', chatSoundEnabled ? '1' : '0');
    const btn = document.getElementById('dcg-chat-sound-btn');
    if (btn) {
      btn.textContent = chatSoundEnabled ? '🔔' : '🔕';
      btn.title = chatSoundEnabled ? 'Sonido de menciones activado' : 'Sonido de menciones silenciado';
    }
    if (chatSoundEnabled) playMentionChime();
  }

  function insertChatEmoji(emoji) {
    const inp = document.getElementById('dcg-chat-input');
    if (!inp) return;
    const start = inp.selectionStart ?? inp.value.length;
    const end = inp.selectionEnd ?? inp.value.length;
    inp.value = inp.value.slice(0, start) + emoji + inp.value.slice(end);
    inp.focus();
    const pos = start + emoji.length;
    inp.setSelectionRange(pos, pos);
  }

  function ensureChatPanel() {
    let panel = document.getElementById('dcg-chat-panel');
    if (panel) return panel;

    panel = document.createElement('section');
    panel.id = 'dcg-chat-panel';
    panel.className = 'dcg-chat-panel' + (chatOpen ? ' open' : '');

        const emojis = ['💿', '🎶', '🔥', '👍', '🎧', '🎸', '🤘', '❤️', '😂', '👏', '🙌', '👀'];
    const emojiBarHtml = emojis
      .map(em => `<button type="button" class="dcg-emoji-btn" onclick="DCG.insertChatEmoji('${em}')" title="Insertar ${em}">${em}</button>`)
      .join('');

    const mediaBtnsHtml = `
      <span class="dcg-chat-media-sep"></span>
      <input type="file" id="dcg-chat-img-file" accept="image/jpeg,image/png,image/webp,image/gif" style="display:none;" onchange="DCG.handleChatImageUpload(this)">
      <button type="button" id="dcg-chat-img-btn" class="dcg-chat-media-btn" onclick="document.getElementById('dcg-chat-img-file').click()" title="Subir imagen al chat">🖼️ Imagen</button>
      <button type="button" id="dcg-chat-gif-btn" class="dcg-chat-media-btn" onclick="DCG.toggleChatGifPicker()" title="Buscar GIF animado">GIF</button>
    `;

    const inputHtml = (currentUser && currentProfile)
      ? `
        <div class="dcg-gif-picker" id="dcg-gif-picker">
          <div class="dcg-gif-search-row">
            <input type="text" id="dcg-gif-search-input" class="dcg-gif-search-input" placeholder="Buscar GIFs animados (ej: vinyl, dj, rock, applause...)" autocomplete="off">
            <button type="button" class="dcg-top-btn" onclick="DCG.toggleChatGifPicker()">✕</button>
          </div>
          <div class="dcg-gif-grid" id="dcg-gif-grid">
            <div style="grid-column:1/-1;text-align:center;color:#71717a;font-size:11.5px;padding:14px;">Cargando GIFs...</div>
          </div>
        </div>
        <div class="dcg-chat-emojis">${emojiBarHtml}${mediaBtnsHtml}</div>
        <form class="dcg-chat-form" id="dcg-chat-form">
          <input type="text" id="dcg-chat-input" class="dcg-chat-input" maxlength="350" placeholder="Escribe un mensaje... (usa @nick para mencionar o #ID para enlazar un disco)" autocomplete="off" required>
          <button type="submit" class="dcg-chat-send">Enviar</button>
        </form>
      `
      : `
        <div class="dcg-chat-form" style="justify-content:center;align-items:center;font-size:11.5px;color:#52525b;">
          <span>Debes <a href="#" onclick="event.preventDefault();DCG.openAuthModal('login')" style="color:#dc2626;font-weight:800;">iniciar sesión</a> para escribir en el chatbox.</span>
        </div>
      `;

    panel.innerHTML = `
      <div class="dcg-chat-head">
        <span>💬 Chatbox de la Comunidad <span class="dcg-chat-subinfo">• Mensajes efímeros (se borran a las 24h)</span></span>
        <div class="dcg-chat-head-actions">
          <button type="button" id="dcg-chat-sound-btn" class="dcg-top-btn" onclick="DCG.toggleChatSound()" title="${chatSoundEnabled ? 'Sonido de menciones activado' : 'Sonido de menciones silenciado'}">${chatSoundEnabled ? '🔔' : '🔕'}</button>
          <button type="button" class="dcg-top-btn" onclick="DCG.toggleChatbox()">Cerrar ✕</button>
        </div>
      </div>
      <div class="dcg-chat-messages" id="dcg-chat-messages">
        <div style="text-align:center;color:#71717a;padding:16px;">Cargando mensajes...</div>
      </div>
      ${inputHtml}
    `;

    const topbar = document.getElementById('dcg-topbar');
    if (topbar && topbar.nextSibling) {
      topbar.parentNode.insertBefore(panel, topbar.nextSibling);
    } else {
      document.body.prepend(panel);
    }

    const form = document.getElementById('dcg-chat-form');
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('dcg-chat-input');
        const text = inp.value.trim();
        if (!text || !currentUser || !currentProfile) return;

        if (text.toLowerCase() === '/clear') {
          const isStaff = currentProfile.role === 'admin' || currentProfile.role === 'mod';
          if (!isStaff) {
            alert('El comando /clear solo está disponible para administradores y moderadores.');
            inp.value = '';
            return;
          }
          if (!confirm('¿Vaciar todos los mensajes del Chatbox ahora mismo?')) return;
          inp.value = '';
          inp.disabled = true;
          try {
            const { error } = await sb.from('chat_messages').delete().gt('id', 0);
            if (error) {
              alert('No se pudo vaciar el chat: ' + error.message);
            } else {
              chatMessages = [];
              renderChatMessages();
            }
          } finally {
            inp.disabled = false;
            inp.focus();
          }
          return;
        }

        inp.value = '';
        inp.disabled = true;
        try {
          const { data: inserted, error } = await sb.from('chat_messages').insert({
            user_id: currentUser.id,
            username: currentProfile.username,
            avatar_url: currentProfile.avatar_url || '',
            role: currentProfile.role || 'user',
            body: text
          }).select().single();

          if (error) {
            alert('No se pudo enviar el mensaje: ' + error.message);
            inp.value = text;
            return;
          }

          if (inserted && !chatMessages.some(m => m.id === inserted.id)) {
            chatMessages.push(inserted);
            renderChatMessages();
          }

          const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          sb.from('chat_messages').delete().lt('created_at', cutoff).then(() => {});
        } finally {
          inp.disabled = false;
          inp.focus();
        }
      };
    }

    return panel;
  }

     let gifSearchTimer = null;

  async function sendChatRawMessage(bodyText) {
    if (!bodyText || !currentUser || !currentProfile) return;
    const { data: inserted, error } = await sb.from('chat_messages').insert({
      user_id: currentUser.id,
      username: currentProfile.username,
      avatar_url: currentProfile.avatar_url || '',
      role: currentProfile.role || 'user',
      body: bodyText
    }).select().single();

    if (error) {
      alert('No se pudo enviar al chat: ' + error.message);
      return;
    }

    if (inserted && !chatMessages.some(m => m.id === inserted.id)) {
      chatMessages.push(inserted);
      renderChatMessages();
    }

    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    sb.from('chat_messages').delete().lt('created_at', cutoff).then(() => {});
  }

  async function handleChatImageUpload(inputEl) {
    const file = inputEl?.files?.[0];
    if (!file || !currentUser || !currentProfile) return;
    inputEl.value = '';

    const btn = document.getElementById('dcg-chat-img-btn');
    const prevTxt = btn ? btn.innerHTML : '🖼️ Imagen';
    if (btn) { btn.disabled = true; btn.innerHTML = '⏳ Subiendo...'; }

    try {
      let publicUrl = '';
      if (file.type === 'image/gif') {
        if (file.size > 3 * 1024 * 1024) {
          alert('El archivo GIF no puede superar los 3 MB.');
          return;
        }
        const filePath = `chat/${currentUser.id}_${Date.now()}.gif`;
        const { error } = await sb.storage.from(cfg.BUCKET_MEDIA).upload(filePath, file, { contentType: 'image/gif', upsert: true });
        if (error) throw error;
        const { data } = sb.storage.from(cfg.BUCKET_MEDIA).getPublicUrl(filePath);
        publicUrl = data.publicUrl;
      } else {
        publicUrl = await uploadOptimizedImage(file, 'chat', 650);
      }

      if (publicUrl) {
        await sendChatRawMessage(`[img]${publicUrl}[/img]`);
      }
    } catch (err) {
      alert('Error al subir imagen: ' + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = prevTxt; }
    }
  }

  async function fetchGiphyGifs(query = '') {
    const grid = document.getElementById('dcg-gif-grid');
    if (!grid) return;
    const apiKey = (window.DECIBELIOS_CONFIG && window.DECIBELIOS_CONFIG.GIPHY_API_KEY) || cfg.GIPHY_API_KEY;
    if (!apiKey) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#dc2626;font-size:11.5px;padding:12px;">Falta configurar GIPHY_API_KEY en config.js</div>';
      return;
    }

    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#71717a;font-size:11.5px;padding:14px;">Buscando GIFs...</div>';
    const qClean = query.trim();
    const SL = String.fromCharCode(47);
    const giphyApiBase = 'https:' + SL + SL + 'api.' + 'giphy' + '.com' + SL + 'v1' + SL + 'gifs' + SL;
    const endpoint = qClean
      ? `${giphyApiBase}search?api_key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(qClean)}&limit=16&rating=pg-13&lang=es`
      : `${giphyApiBase}trending?api_key=${encodeURIComponent(apiKey)}&limit=16&rating=pg-13`;

    try {
      const res = await fetch(endpoint);
      const json = await res.json();
      const list = Array.isArray(json.data) ? json.data : [];
      if (!list.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#71717a;font-size:11.5px;padding:14px;">No se encontraron GIFs con esa búsqueda.</div>';
        return;
      }

      grid.innerHTML = list.map(g => {
        const preview = g.images?.fixed_width_small?.url || g.images?.fixed_width?.url || '';
        const sendUrl = g.images?.fixed_width?.url || preview;
        if (!preview || !sendUrl) return '';
        return `<img src="${esc(preview)}" class="dcg-gif-item" loading="lazy" alt="GIF" onclick="DCG.selectChatGif('${esc(sendUrl)}')">`;
      }).join('');
    } catch (e) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#dc2626;font-size:11.5px;padding:12px;">Error conectando con Giphy.</div>';
    }
  }

  function toggleChatGifPicker() {
    const picker = document.getElementById('dcg-gif-picker');
    const btn = document.getElementById('dcg-chat-gif-btn');
    if (!picker) return;
    const willOpen = !picker.classList.contains('open');
    picker.classList.toggle('open', willOpen);
    if (btn) btn.classList.toggle('active', willOpen);

    if (willOpen) {
      const inp = document.getElementById('dcg-gif-search-input');
      if (inp && !inp.dataset.bound) {
        inp.dataset.bound = '1';
        inp.addEventListener('input', () => {
          clearTimeout(gifSearchTimer);
          gifSearchTimer = setTimeout(() => fetchGiphyGifs(inp.value), 350);
        });
      }
      fetchGiphyGifs(inp ? inp.value : '');
      if (inp) inp.focus();
    }
  }

  async function selectChatGif(gifUrl) {
    const picker = document.getElementById('dcg-gif-picker');
    const btn = document.getElementById('dcg-chat-gif-btn');
    if (picker) picker.classList.remove('open');
    if (btn) btn.classList.remove('active');
    await sendChatRawMessage(`[img]${gifUrl}[/img]`);
  }

  function formatChatHour(iso) {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

       function formatChatBody(raw) {
    let txt = esc(raw);

    txt = txt.replace(/\[img\](https?:\/\/[^\s<[\]]+)\[\/img\]/gi, (_, imgUrl) => {
      return `<a href="${imgUrl}" target="_blank" rel="noopener noreferrer" title="Ver imagen a tamaño completo"><img src="${imgUrl}" class="dcg-chat-attachment" loading="lazy" alt="Imagen adjunta"></a>`;
    });

    txt = txt.replace(/(?:https?:\/\/[^\s<]+)?disco\.html\?id=(\d+)(?:[^\s<]*)?/gi, (_, id) => {
      return `<a href="disco.html?id=${id}" class="dcg-chat-disco-link" title="Abrir ficha del disco #${id}">💿 Ver Disco #${id}</a>`;
    });

    txt = txt.replace(/(^|\s)(https?:\/\/[^\s<]+)/gi, (_, pre, url) => {
      return `${pre}<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;text-decoration:underline;font-weight:700;">${url}</a>`;
    });

    txt = txt.replace(/(^|\s)#(\d{1,6})(?![a-zA-Z0-9_])/g, (_, pre, id) => {
      return `${pre}<a href="disco.html?id=${id}" class="dcg-chat-disco-link" title="Abrir ficha del disco #${id}">💿 Disco #${id}</a>`;
    });

    txt = txt.replace(/@([a-zA-Z0-9_.-]+)/g, '<strong style="color:#dc2626;">@$1</strong>');

    return txt;
  }

  function renderChatMessages() {
    const box = document.getElementById('dcg-chat-messages');
    if (!box) return;

    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    chatMessages = chatMessages.filter(m => new Date(m.created_at).getTime() >= cutoffMs);

    if (!chatMessages.length) {
      box.innerHTML = '<div style="text-align:center;color:#71717a;padding:18px;">No hay mensajes en las últimas 24 horas. ¡Rompe el hielo!</div>';
      return;
    }

    const isStaff = currentProfile && (currentProfile.role === 'admin' || currentProfile.role === 'mod');

    box.innerHTML = chatMessages.map(m => {
      const isMention = isMentionForMe(m.body);
      const roleBadge = m.role === 'admin'
        ? '<span class="dcg-chat-role" style="background:#dc2626;">ADMIN</span>'
        : (m.role === 'mod'
          ? '<span class="dcg-chat-role" style="background:#1e3a8a;">MOD</span>'
          : (m.role === 'colaborador' ? '<span class="dcg-chat-role" style="background:#047857;">COLAB</span>' : ''));
      const avImg = m.avatar_url ? `<img src="${esc(m.avatar_url)}" class="dcg-chat-av" alt="">` : '';
      const canDel = isStaff || (currentUser && m.user_id === currentUser.id);
      const formattedBody = formatChatBody(m.body);

      return `
        <div class="dcg-chat-row ${isMention ? 'mention-me' : ''}" data-chat-id="${m.id}">
          <div class="dcg-chat-left">
            <span class="dcg-chat-time">[${formatChatHour(m.created_at)}]</span>
            ${avImg}
            <span class="dcg-chat-nick" onclick="DCG.mentionInChat('${esc(m.username)}')" title="Mencionar a ${esc(m.username)}">${esc(m.username)}</span>
            ${roleBadge}:
            <span class="dcg-chat-text">${formattedBody}</span>
          </div>
          ${canDel ? `<button type="button" class="dcg-chat-del" onclick="DCG.deleteChatMsg(${m.id})" title="Borrar mensaje">✕</button>` : ''}
        </div>
      `;
    }).join('');

    box.scrollTop = box.scrollHeight;
  }

  function handleIncomingChatMsg(msg) {
    if (!msg || chatMessages.some(m => m.id === msg.id)) return;
    chatMessages.push(msg);
    renderChatMessages();
    const isFromOther = !currentUser || msg.user_id !== currentUser.id;
    if (isFromOther) {
      if (isMentionForMe(msg.body)) playMentionChime();
      if (!chatOpen) {
        chatUnread++;
        renderTopbar();
      }
    }
  }

  async function fetchRecentChatMessages() {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data } = await sb
      .from('chat_messages')
      .select('*')
      .gte('created_at', cutoff)
      .order('created_at', { ascending: true })
      .limit(100);

    if (Array.isArray(data)) {
      const prevIds = new Set(chatMessages.map(m => m.id));
      const newOnes = data.filter(m => !prevIds.has(m.id));
      const deleted = data.length !== (chatMessages.length + newOnes.length);
      if (newOnes.length || deleted) {
        chatMessages = data;
        renderChatMessages();
        newOnes.forEach(m => {
          if ((!currentUser || m.user_id !== currentUser.id) && isMentionForMe(m.body)) {
            playMentionChime();
          }
        });
      }
    }
  }

  async function initChatbox() {
    ensureChatPanel();
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data } = await sb
      .from('chat_messages')
      .select('*')
      .gte('created_at', cutoff)
      .order('created_at', { ascending: true })
      .limit(100);

    chatMessages = data || [];
    renderChatMessages();

    if (!chatChannel) {
      chatChannel = sb.channel('dcg-public-chat')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, payload => {
          handleIncomingChatMsg(payload.new);
        })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, payload => {
          chatMessages = chatMessages.filter(m => m.id !== payload.old.id);
          renderChatMessages();
        })
        .subscribe();

      setInterval(() => {
        if (chatOpen) fetchRecentChatMessages();
      }, 8000);
    }
  }

  function toggleChatbox() {
    const panel = ensureChatPanel();
    chatOpen = !chatOpen;
    localStorage.setItem('dcg_chat_open', chatOpen ? '1' : '0');
    panel.classList.toggle('open', chatOpen);
    if (chatOpen) {
      chatUnread = 0;
      renderTopbar();
      renderChatMessages();
      const inp = document.getElementById('dcg-chat-input');
      if (inp) inp.focus();
    } else {
      renderTopbar();
    }
  }

  function mentionInChat(nick) {
    if (!chatOpen) toggleChatbox();
    const inp = document.getElementById('dcg-chat-input');
    if (inp) {
      inp.value = (inp.value ? inp.value + ' ' : '') + '@' + nick + ' ';
      inp.focus();
    }
  }

  async function deleteChatMsg(id) {
    await sb.from('chat_messages').delete().eq('id', id);
    chatMessages = chatMessages.filter(m => m.id !== id);
    renderChatMessages();
  }
    function isEnglishActive() {
    return /(?:^|;\s*)googtrans=\/es\/en(?:;|$)/.test(document.cookie) || localStorage.getItem('dcg_lang') === 'en';
  }

  function initGoogleTranslateEngine() {
    if (document.getElementById('dcg-gt-script')) return;
    const holder = document.createElement('div');
    holder.id = 'google_translate_element';
    holder.style.display = 'none';
    document.body.appendChild(holder);

    window.googleTranslateElementInit = function() {
      if (window.google && window.google.translate) {
        new window.google.translate.TranslateElement({
          pageLanguage: 'es',
          includedLanguages: 'en,es',
          autoDisplay: false
        }, 'google_translate_element');
      }
    };

    const s = document.createElement('script');
    s.id = 'dcg-gt-script';
    const SL = String.fromCharCode(47);
    const gtHost = ['translate', 'googleapis', 'com'].join('.');
    s.src = 'https:' + SL + SL + gtHost + SL + 'translate_a' + SL + 'element.js?cb=googleTranslateElementInit';
    s.async = true;
    document.body.appendChild(s);
  }

  function toggleLanguage() {
    const goEn = !isEnglishActive();
    localStorage.setItem('dcg_lang', goEn ? 'en' : 'es');
    const val = goEn ? '/es/en' : '/es/es';
    const host = window.location.hostname;
    document.cookie = `googtrans=${val}; path=/`;
    if (host && host.includes('.')) {
      document.cookie = `googtrans=${val}; path=/; domain=${host}`;
      document.cookie = `googtrans=${val}; path=/; domain=.${host}`;
    }
    window.location.reload();
  }

  function renderTopbar() {
    let top = document.getElementById('dcg-topbar');
    if (!top) {
      top = document.createElement('div');
      top.id = 'dcg-topbar';
      top.className = 'dcg-topbar';
      document.body.prepend(top);
    }

    initGoogleTranslateEngine();

    if (currentUser) {
      sb.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', currentUser.id).then(() => {});
    }

    const enActive = isEnglishActive();
    const chatBtnHtml = `
      <button type="button" class="dcg-top-btn ${chatOpen ? 'chat-active' : ''}" onclick="DCG.toggleChatbox()" title="Abrir o cerrar el Chatbox">
        💬 Chatbox ${chatUnread > 0 ? `<span class="dcg-badge-count">${chatUnread}</span>` : ''}
      </button>
      <button type="button" class="dcg-top-btn notranslate ${enActive ? 'lang-active' : ''}" onclick="DCG.toggleLanguage()" title="${enActive ? 'Volver a Español' : 'Translate to English'}">
        🌐 ${enActive ? 'ES' : 'EN'}
      </button>
    `;

    if (!currentUser || !currentProfile) {
      top.innerHTML = `
        <div class="dcg-topbar-left">
          <a href="index.html" class="dcg-topbar-brand notranslate">DECI<span>BELIOS</span></a>
          ${chatBtnHtml}
        </div>
        <div class="dcg-topbar-right">
          <button type="button" class="dcg-top-btn" onclick="DCG.openAuthModal('login')">Iniciar Sesión</button>
          <button type="button" class="dcg-top-btn red" onclick="DCG.openAuthModal('register')">Registrarse</button>
        </div>
      `;
    } else {
      const isStaff = currentProfile.role === 'admin' || currentProfile.role === 'mod';
      const av = currentProfile.avatar_url
        ? `<img src="${esc(currentProfile.avatar_url)}" alt="">`
        : `<span class="dcg-av-ini">${esc(currentProfile.username.charAt(0).toUpperCase())}</span>`;
      const badgeRole = currentProfile.role === 'admin'
        ? '<span class="dcg-badge-count notranslate">ADMIN</span>'
        : (currentProfile.role === 'mod'
          ? '<span class="dcg-badge-count notranslate" style="background:#1e3a8a;">MOD</span>'
          : (currentProfile.role === 'colaborador' ? '<span class="dcg-badge-count notranslate" style="background:#047857;">COLABORADOR</span>' : ''));
      const staffBtn = isStaff
        ? `<a href="paginas.html?v=admin" class="dcg-top-btn" style="background:#7f1d1d;border-color:#dc2626;color:#fff;">🛡️ Admin</a>`
        : '';

      top.innerHTML = `
        <div class="dcg-topbar-left">
          <a href="index.html" class="dcg-topbar-brand notranslate">DECI<span>BELIOS</span></a>
          <a href="paginas.html?v=perfil&u=${encodeURIComponent(currentProfile.username)}" class="dcg-user-pill notranslate">
            ${av}
            <span>${esc(currentProfile.username)}</span>
            ${badgeRole}
          </a>
          ${chatBtnHtml}
        </div>
        <div class="dcg-topbar-right">
          <button type="button" class="dcg-top-btn" onclick="DCG.toggleNotifDropdown(event)" title="Notificaciones">
            🔔 ${unreadNotifsCount > 0 ? `<span class="dcg-badge-count" id="dcg-notif-badge">${unreadNotifsCount}</span>` : ''}
          </button>
          <button type="button" class="dcg-top-btn" onclick="DCG.openPMModal()">
            ✉️ Mensajes ${unreadPMs > 0 ? `<span class="dcg-badge-count">${unreadPMs}</span>` : ''}
          </button>
          ${staffBtn}
          <a href="publicar.html" class="dcg-top-btn red">+ Subir Disco</a>
          <button type="button" class="dcg-top-btn" onclick="DCG.logout()">Salir</button>
        </div>
      `;
    }
  }


  function iniciarDestellosCabecera() {
    const box = document.getElementById('dcg-snow-box');
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';

    for (let i = 0; i < 34; i++) {
      const flake = document.createElement('span');
      flake.className = 'dcg-snow-dot';
      const size = 2.5 + Math.random() * 3.5;
      const dur = 3.5 + Math.random() * 4;
      const delay = -Math.random() * 6;
      const leftPos = 43 + Math.random() * 44;
      flake.style.cssText = `width:${size}px;height:${size}px;left:${leftPos}%;animation-duration:${dur}s;animation-delay:${delay}s;`;
      box.appendChild(flake);
    }

    const colores = ['#ffffff', '#fde047', '#ef4444', '#ffffff'];
    for (let j = 0; j < 22; j++) {
      const sp = document.createElement('span');
      sp.className = 'dcg-sparkle-dot';
      const size = 2.5 + Math.random() * 3.5;
      const col = colores[j % colores.length];
      const dur = 0.9 + Math.random() * 1.4;
      const delay = -Math.random() * 2;
      const leftPos = 45 + Math.random() * 40;
      const topPos = 22 + Math.random() * 52;
      sp.style.cssText = `width:${size}px;height:${size}px;left:${leftPos}%;top:${topPos}%;background:${col};box-shadow:0 0 7px 2px ${col};animation-duration:${dur}s;animation-delay:${delay}s;`;
      box.appendChild(sp);
    }
  }

     function iniciarSintoniaRadio() {
    const btn = document.getElementById('dcg-btn-intro-audio');
    const audioUrl = (window.DECIBELIOS_CONFIG && window.DECIBELIOS_CONFIG.SINTONIA_INTRO) || cfg.SINTONIA_INTRO;
    if (!btn || btn.dataset.bound || !audioUrl) return;
    btn.dataset.bound = '1';

    const audio = new Audio(audioUrl);
    audio.loop = true;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (audio.paused) {
        audio.play().then(() => {
          btn.classList.add('playing');
          btn.title = 'Sintonía sonando (clic para pausar)';
        }).catch(() => {});
      } else {
        audio.pause();
        btn.classList.remove('playing');
        btn.title = 'Escuchar Radio / Sintonía de Decibelios';
      }
    });
  }

  function openAuthModal(mode = 'login') {
    let ov = document.getElementById('dcg-auth-modal');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'dcg-auth-modal';
      ov.className = 'dcg-modal-overlay';
      ov.addEventListener('click', e => { if (e.target === ov) ov.classList.remove('open'); });
      document.body.appendChild(ov);
    }
    const isReg = mode === 'register';
    ov.innerHTML = `
      <div class="dcg-modal-box">
        <div class="dcg-modal-head">
          <span>${isReg ? 'Crear cuenta en Decibelios' : 'Iniciar sesión'}</span>
          <button type="button" class="dcg-top-btn" onclick="document.getElementById('dcg-auth-modal').classList.remove('open')">✕</button>
        </div>
        <form class="dcg-modal-body" id="dcg-auth-form">
          ${isReg ? `<div class="dcg-field"><label>Nombre de usuario (Nick)</label><input type="text" id="dcg-auth-user" required minlength="3" placeholder="Ej: L3G3Nd"></div>` : ''}
      <div class="dcg-field"><label>Correo electrónico</label><input type="email" id="dcg-auth-email" required placeholder="tu@correo.com"></div>
          <div class="dcg-field">
            <label>Contraseña (mínimo 6 caracteres)</label>
            <div class="dcg-pass-wrap">
              <input type="password" id="dcg-auth-pass" required minlength="6">
              <button type="button" id="dcg-toggle-pass" class="dcg-pass-toggle" title="Mostrar contraseña" aria-label="Mostrar contraseña">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                </svg>
              </button>
            </div>
          </div>
          <div id="dcg-auth-err" style="color:#dc2626;font-size:12px;font-weight:700;margin-bottom:10px;"></div>
          <button type="submit" class="dcg-dl-unlocked" style="width:100%;justify-content:center;">${isReg ? 'Registrarme ahora' : 'Entrar'}</button>
          <div style="margin-top:12px;text-align:center;font-size:12px;">
            ${isReg
              ? '¿Ya tienes cuenta? <a href="#" onclick="event.preventDefault();DCG.openAuthModal(\'login\')" style="color:#dc2626;font-weight:700;">Inicia sesión</a>'
              : '¿No tienes cuenta? <a href="#" onclick="event.preventDefault();DCG.openAuthModal(\'register\')" style="color:#dc2626;font-weight:700;">Regístrate gratis</a>'}
          </div>
        </form>
      </div>
    `;
    ov.classList.add('open');
   const passInput = document.getElementById('dcg-auth-pass');
    const togglePassBtn = document.getElementById('dcg-toggle-pass');
    if (passInput && togglePassBtn) {
      const eyeOpenSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
      const eyeOffSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;

      togglePassBtn.addEventListener('click', () => {
        const isHidden = passInput.type === 'password';
        passInput.type = isHidden ? 'text' : 'password';
        togglePassBtn.innerHTML = isHidden ? eyeOffSvg : eyeOpenSvg;
        togglePassBtn.title = isHidden ? 'Ocultar contraseña' : 'Mostrar contraseña';
        passInput.focus();
      });
    }

    document.getElementById('dcg-auth-form').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('dcg-auth-err');
      errBox.textContent = 'Procesando...';
      const email = document.getElementById('dcg-auth-email').value.trim();
      const password = document.getElementById('dcg-auth-pass').value;

      if (isReg) {
        const username = document.getElementById('dcg-auth-user').value.trim();
        if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
          errBox.textContent = 'El nick no puede tener espacios, tildes ni caracteres raros (solo letras, números, _ , - o .).';
          return;
        }
        if (/^\d+$/.test(username)) {
          errBox.textContent = 'El nick no puede estar compuesto únicamente por números.';
          return;
        }
        if (/[A-Z]/.test(username) && !/[a-z]/.test(username)) {
          errBox.textContent = 'No se permiten nicks escritos completamente en MAYÚSCULAS (ej: usa Alfredo o alfredo).';
          return;
        }
        const { data: existingUser } = await sb.from('profiles').select('id').ilike('username', username).maybeSingle();
        if (existingUser) {
          errBox.textContent = 'Ese nombre de usuario ya está en uso. Elige otro.';
          return;
        }
        const { error } = await sb.auth.signUp({
          email,
          password,
          options: { data: { username } }
        });
        if (error) { errBox.textContent = error.message; return; }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) { errBox.textContent = 'Correo o contraseña incorrectos.'; return; }
      }
      window.location.reload();
    };
  }

  async function logout() {
    await sb.auth.signOut();
    window.location.reload();
  }

  async function openPMModal(toUsername = '', defaultSubject = '', defaultBody = '') {
    if (!currentUser) { openAuthModal('login'); return; }
    let ov = document.getElementById('dcg-pm-modal');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'dcg-pm-modal';
      ov.className = 'dcg-modal-overlay';
      ov.addEventListener('click', e => { if (e.target === ov) ov.classList.remove('open'); });
      document.body.appendChild(ov);
    }
    ov.classList.add('open');
    ov.innerHTML = `<div class="dcg-modal-box" style="max-width:560px;"><div class="dcg-modal-head"><span>Mensajes Privados</span><button type="button" class="dcg-top-btn" onclick="document.getElementById('dcg-pm-modal').classList.remove('open')">✕</button></div><div class="dcg-modal-body">Cargando mensajes...</div></div>`;

    const { data: msgs } = await sb
      .from('private_messages')
      .select('*, sender:sender_id(username), receiver:receiver_id(username)')
      .or(`sender_id.eq.${currentUser.id},receiver_id.eq.${currentUser.id}`)
      .order('created_at', { ascending: false })
      .limit(20);

    await sb.from('private_messages').update({ is_read: true }).eq('receiver_id', currentUser.id).eq('is_read', false);
    unreadPMs = 0;
    renderTopbar();

    const listHtml = (msgs && msgs.length)
      ? msgs.map(m => `
        <div style="border-bottom:1px solid #e5e7eb;padding:8px 0;">
          <div style="font-weight:700;font-size:12px;">${esc(m.subject)} <span style="font-weight:400;color:#6b7280;">(${esc(m.sender?.username)} → ${esc(m.receiver?.username)} • ${formatDate(m.created_at)})</span></div>
          <div style="font-size:12.5px;margin-top:3px;color:#27272a;">${esc(m.body)}</div>
        </div>
      `).join('')
      : '<div style="color:#6b7280;font-size:12px;padding:8px 0;">No tienes mensajes privados todavía.</div>';

    ov.querySelector('.dcg-modal-body').innerHTML = `
      <form id="dcg-pm-form" style="background:#f8fafc;padding:10px;border-radius:6px;border:1px solid #e2e8f0;margin-bottom:12px;">
        <div style="font-weight:800;font-size:11.5px;margin-bottom:8px;text-transform:uppercase;">Enviar nuevo mensaje</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
          <input type="text" id="dcg-pm-to" placeholder="Usuario destino" value="${esc(toUsername)}" required style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:4px;">
          <input type="text" id="dcg-pm-subj" placeholder="Asunto" value="${esc(defaultSubject)}" required style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:4px;">
        </div>
        <textarea id="dcg-pm-body" rows="3" placeholder="Escribe tu mensaje..." required style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:4px;margin-bottom:8px;">${esc(defaultBody)}</textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span id="dcg-pm-status" style="font-size:11.5px;font-weight:700;color:#dc2626;"></span>
          <button type="submit" class="dcg-dl-unlocked" style="padding:6px 14px;">Enviar MP</button>
        </div>
      </form>
      <div style="max-height:260px;overflow-y:auto;">${listHtml}</div>
    `;

    document.getElementById('dcg-pm-form').onsubmit = async (e) => {
      e.preventDefault();
      const st = document.getElementById('dcg-pm-status');
      const toName = document.getElementById('dcg-pm-to').value.trim();
      const { data: dest } = await sb.from('profiles').select('id').ilike('username', toName).maybeSingle();
      if (!dest) { st.textContent = 'Usuario no encontrado.'; return; }
      await sb.from('private_messages').insert({
        sender_id: currentUser.id,
        receiver_id: dest.id,
        subject: document.getElementById('dcg-pm-subj').value.trim(),
        body: document.getElementById('dcg-pm-body').value.trim()
      });
      openPMModal();
    };
  }
  async function uploadOptimizedImage(file, folder = 'covers', maxSide = 800) {
    if (!currentUser) throw new Error('Inicia sesión para subir imágenes.');
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const keepAlpha = folder === 'logos' || file.type === 'image/png' || file.type === 'image/webp';
    const mime = keepAlpha ? 'image/png' : 'image/jpeg';
    const ext = keepAlpha ? 'png' : 'jpg';
    const blob = await new Promise(res => canvas.toBlob(res, mime, 0.9));
    const filePath = `${folder}/${currentUser.id}_${Date.now()}.${ext}`;
    const { error } = await sb.storage.from(cfg.BUCKET_MEDIA).upload(filePath, blob, { contentType: mime, upsert: true });
    if (error) throw error;
    const { data } = sb.storage.from(cfg.BUCKET_MEDIA).getPublicUrl(filePath);
    return data.publicUrl;
  }

    function obtenerCalidadesDisco(disco) {
    const lista = [];
    const vistos = new Set();

    // 1. Formato principal original (bitrate + link_descarga)
    const fmtBase = (disco.bitrate || 'MP3 320 kbps').trim();
    const urlBase = (disco.link_descarga || '').trim();
    if (fmtBase) {
      lista.push({ formato: fmtBase, url: urlBase, autor: '' });
      vistos.add(fmtBase.toUpperCase());
    }

    // 2. Formatos extra guardados en enlaces_descarga (cuando el disco está desbloqueado)
    let extras = disco.enlaces_descarga;
    if (typeof extras === 'string') {
      try { extras = JSON.parse(extras); } catch (e) { extras = {}; }
    }
    if (extras && typeof extras === 'object') {
      Object.entries(extras).forEach(([fmt, val]) => {
        const cleanFmt = String(fmt || '').trim();
        const url = typeof val === 'string' ? val.trim() : (val?.url || '').trim();
        const autor = typeof val === 'object' && val?.autor ? String(val.autor).trim() : '';
        if (cleanFmt && !vistos.has(cleanFmt.toUpperCase())) {
          lista.push({ formato: cleanFmt, url, autor });
          vistos.add(cleanFmt.toUpperCase());
        }
      });
    }

    // 3. Nombres públicos desde formatos_disponibles (cuando las URLs están ocultas)
    if (Array.isArray(disco.formatos_disponibles)) {
      disco.formatos_disponibles.forEach(fmt => {
        const cleanFmt = String(fmt || '').trim();
        if (cleanFmt && !vistos.has(cleanFmt.toUpperCase())) {
          lista.push({ formato: cleanFmt, url: '', autor: '' });
          vistos.add(cleanFmt.toUpperCase());
        }
      });
    }

    return lista;
  }

  
   async function resolverMuestrasMP3(disco) {
    const rawIn = (disco.archive_url || '').trim();
    const rows = (disco.tracklist || '').split('\n').map(l => l.trim()).filter(Boolean);
    if (!rawIn || !rows.length) return [];

    // 1. Soporte GitHub (jsDelivr, tree, blob, raw)
    const mCdn = rawIn.match(/cdn\.jsdelivr\.net\/gh\/([^\/]+)\/([^@\/]+)@([^\/]+)\/(.+)$/i);
    const mGh = rawIn.match(/github\.com\/([^\/]+)\/([^\/]+)\/(?:tree|blob)\/(?:refs\/heads\/)?([^\/]+)\/(.+)$/i)
             || rawIn.match(/raw\.githubusercontent\.com\/([^\/]+)\/([^\/]+)\/(?:refs\/heads\/)?([^\/]+)\/(.+)$/i);
    const m = mCdn || mGh;

    if (m) {
      const owner = m[1], repo = m[2], branch = m[3];
      const folderPath = decodeURIComponent(m[4].replace(/\/+$/, ''));
      const SL = String.fromCharCode(47);
      const apiHost = 'https:' + SL + SL + 'api.' + 'github' + '.com' + SL + 'repos' + SL;
      const apiUrl = `${apiHost}${owner}/${repo}/contents/${folderPath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`;
      try {
        const res = await fetch(apiUrl);
        if (res.ok) {
          const files = await res.json();
          const mp3s = (Array.isArray(files) ? files : [])
            .filter(f => f.type === 'file' && /\.mp3$/i.test(f.name))
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
            .map(f => f.download_url);
          if (mp3s.length) return mp3s;
        }
      } catch (e) {}
    }

    // 2. Soporte Archive.org (archive.org/details/ID o archive.org/download/ID)
    const mArch = rawIn.match(/archive\.org\/(?:details|download|metadata)\/([^\/?#]+)/i);
    if (mArch) {
      const itemId = decodeURIComponent(mArch[1]);
      const SL = String.fromCharCode(47);
      const archBase = 'https:' + SL + SL + 'archive.org' + SL;
      try {
        const res = await fetch(archBase + 'metadata' + SL + encodeURIComponent(itemId));
        if (res.ok) {
          const meta = await res.json();
          const files = Array.isArray(meta.files) ? meta.files : [];
          let mp3Files = files.filter(f => f.source === 'original' && /\.mp3$/i.test(f.name));
          if (!mp3Files.length) {
            mp3Files = files.filter(f => /\.mp3$/i.test(f.name));
          }
          const mp3s = mp3Files
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
            .map(f => archBase + 'download' + SL + encodeURIComponent(itemId) + SL + f.name.split('/').map(encodeURIComponent).join('/'));
          if (mp3s.length) return mp3s;
        }
      } catch (e) {}
    }

    // 3. Soporte enlace directo a un único archivo MP3
    if (/\.mp3(\?.*)?$/i.test(rawIn)) {
      return [rawIn];
    }

    // 4. Soporte Bunny.net Storage + Pull Zone
    const bunnyZone = window.BUNNY_STORAGE_ZONE || 'decibelios-audio';
    const bunnyCdn = window.BUNNY_CDN_HOST || 'decibelios-audio.b-cdn.net';
    const bunnyKey = window.BUNNY_READ_KEY || '';
    let bunnyFolder = null;

    if (/^bunny:/i.test(rawIn)) {
      bunnyFolder = rawIn.replace(/^bunny:/i, '').replace(/^\/+|\/+$/g, '');
    } else if (rawIn.includes(bunnyCdn)) {
      const idx = rawIn.indexOf(bunnyCdn);
      const afterHost = rawIn.slice(idx + bunnyCdn.length).replace(/^\/+|\/+$/g, '');
      if (afterHost && !/\.mp3(\?.*)?$/i.test(afterHost)) {
        bunnyFolder = decodeURIComponent(afterHost);
      }
    }

    if (bunnyFolder !== null && bunnyKey) {
      const SL = String.fromCharCode(47);
      const encodedFolder = bunnyFolder.split(SL).filter(Boolean).map(encodeURIComponent).join(SL);
      const storageHost = ['storage', 'bunnycdn', 'com'].join('.');
      const storageApi = 'https:' + SL + SL + storageHost + SL + encodeURIComponent(bunnyZone) + SL + encodedFolder + SL;
      const cdnBase = 'https:' + SL + SL + bunnyCdn + SL + encodedFolder + SL;
      try {
        const res = await fetch(storageApi, {
          headers: {
            'AccessKey': bunnyKey,
            'Accept': 'application/json'
          }
        });
        if (res.ok) {
          const items = await res.json();
          const mp3s = (Array.isArray(items) ? items : [])
            .filter(f => !f.IsDirectory && /\.mp3$/i.test(f.ObjectName || ''))
            .sort((a, b) => (a.ObjectName || '').localeCompare((b.ObjectName || ''), undefined, { numeric: true }))
            .map(f => cdnBase + encodeURIComponent(f.ObjectName));
          if (mp3s.length) return mp3s;
        }
      } catch (e) {}
    }

    return [];
  }

  return {
    sb,
    esc,
    formatDate,
    buscarLogoSello,
    esComentarioValido,
    renderRichText,
    initSession,
    renderShell,
    openAuthModal,
    logout,
    openPMModal,
    toggleNotifDropdown,
    dismissNotif,
    dismissAllNotifs,
    toggleChatbox,
    toggleLanguage,
    toggleChatSound,
    insertChatEmoji,
    handleChatImageUpload,
    toggleChatGifPicker,
    selectChatGif,
    mentionInChat,
    deleteChatMsg,
    hideLoader,
    completarPeticionPorDiscogs: async function(discoId, discogsUrl) {
      if (!currentUser || !discoId || !discogsUrl) return;
      const m = String(discogsUrl).match(/discogs\.com\/(?:[^\/]+\/)?(release|master)\/(\d+)/i);
      if (!m) return;
      const needle = `${m[1].toLowerCase()}/${m[2]}`;
      const { data: pendientes } = await sb
        .from('peticiones')
        .select('id, discogs_url')
        .eq('estado', 'pendiente');
      const coincidencias = (pendientes || []).filter(p => (p.discogs_url || '').toLowerCase().includes(needle));
      for (const req of coincidencias) {
        await sb.from('peticiones').update({
          estado: 'completada',
          disco_id: discoId,
          completado_por: currentUser.id
        }).eq('id', req.id);
      }
    },

    uploadOptimizedImage,
    resolverMuestrasMP3,
    obtenerCalidadesDisco,
    getUser: () => currentUser,

    getProfile: () => currentProfile
  };
})();

const _dcgFooterTimer = setInterval(() => {
  const f = document.querySelector('footer, .dcg-footer, .decibelios-footer');
  if (f) {
    if (!f.innerHTML.includes('L3G3Nd')) {
      f.innerHTML = 'DECIBELIOS © 2026 — Comunidad de preservación sonora y coleccionismo musical &nbsp;|&nbsp; Diseño: <a href="paginas.html?v=perfil&u=L3G3Nd" style="color:#22d3ee;font-weight:800;text-decoration:none;">L3G3Nd</a>';
    }
    clearInterval(_dcgFooterTimer);
  }
}, 300);

/* =========================================================
   HOVERCARD DE USUARIO AL PASAR EL RATÓN POR UN NICK
   ========================================================= */
(function initUserHovercard() {
  const userCache = {};
  let cardEl = null;
  let showTimer = null;
  let hideTimer = null;
  let activeNick = '';

  function ensureCard() {
    if (cardEl) return cardEl;
    cardEl = document.createElement('div');
    cardEl.id = 'dcg-user-hovercard';
    cardEl.className = 'dcg-user-hovercard';
    cardEl.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    cardEl.addEventListener('mouseleave', () => scheduleHide());
    document.body.appendChild(cardEl);
    return cardEl;
  }

  function scheduleHide() {
    clearTimeout(showTimer);
    hideTimer = setTimeout(() => {
      if (cardEl) cardEl.classList.remove('open');
      activeNick = '';
    }, 220);
  }

  function extractUsername(anchor) {
    if (!anchor) return '';
    const href = anchor.getAttribute('href') || '';
    if (href.includes('v=perfil') && href.includes('u=')) {
      try {
        const uParam = new URL(href, window.location.origin).searchParams.get('u');
        if (uParam) return uParam.trim();
      } catch (e) {}
    }
    if (anchor.classList.contains('dcg-uploader-link')) {
      return anchor.textContent.trim();
    }
    return '';
  }

  async function fetchUserCardData(nick) {
    const key = nick.toLowerCase();
    if (userCache[key]) return userCache[key];

    const { data: prof } = await DCG.sb
      .from('profiles')
      .select('id, username, avatar_url, role, created_at')
      .ilike('username', nick)
      .maybeSingle();

    if (!prof) return null;

    const { count } = await DCG.sb
      .from('discos')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', prof.id);

    const info = { ...prof, discosCount: count || 0 };
    userCache[key] = info;
    return info;
  }

  function positionCard(anchor) {
    const el = ensureCard();
    const rect = anchor.getBoundingClientRect();
    const cardW = 260;
    const cardH = 148;

    let left = rect.left + (rect.width / 2) - (cardW / 2);
    if (left < 10) left = 10;
    if (left + cardW > window.innerWidth - 10) left = window.innerWidth - cardW - 10;

    let top = rect.bottom + 8;
    if (top + cardH > window.innerHeight - 10) {
      top = Math.max(10, rect.top - cardH - 8);
    }

    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  async function renderCard(anchor, nick) {
    const el = ensureCard();
    activeNick = nick.toLowerCase();
    positionCard(anchor);

    el.innerHTML = `<div style="padding:18px;text-align:center;font-size:11.5px;color:#71717a;">Cargando ficha de <strong>${DCG.esc(nick)}</strong>...</div>`;
    el.classList.add('open');

    const info = await fetchUserCardData(nick);
    if (activeNick !== nick.toLowerCase()) return;

    if (!info) {
      el.innerHTML = `<div style="padding:14px;text-align:center;font-size:11.5px;color:#71717a;">Usuario no disponible.</div>`;
      return;
    }

    const me = DCG.getUser ? DCG.getUser() : null;
    const isMe = me && me.id === info.id;

    const avHtml = info.avatar_url
      ? `<img src="${DCG.esc(info.avatar_url)}" class="dcg-hc-av" alt="">`
      : `<div class="dcg-hc-av-ini">${DCG.esc(info.username.charAt(0).toUpperCase())}</div>`;

    const roleBadge = info.role === 'admin'
      ? '<span class="dcg-hc-role" style="background:#dc2626;">ADMIN</span>'
      : (info.role === 'mod'
        ? '<span class="dcg-hc-role" style="background:#1e3a8a;">MOD</span>'
        : (info.role === 'colaborador'
          ? '<span class="dcg-hc-role" style="background:#047857;">COLABORADOR</span>'
          : '<span class="dcg-hc-role" style="background:#52525b;">MIEMBRO</span>'));

    const pmBtnHtml = !isMe
      ? `<button type="button" class="dcg-hc-btn red" onclick="document.getElementById('dcg-user-hovercard')?.classList.remove('open');DCG.openPMModal('${DCG.esc(info.username)}')">✉️ Mensaje</button>`
      : '';

    el.innerHTML = `
      <div class="dcg-hc-top">
        ${avHtml}
        <div class="dcg-hc-meta">
          <div class="dcg-hc-name notranslate">${DCG.esc(info.username)}</div>
          <div style="margin-top:3px;">${roleBadge}</div>
          <div class="dcg-hc-stat">💿 <strong>${info.discosCount}</strong> discos aportados</div>
        </div>
      </div>
      <div class="dcg-hc-actions">
        <a href="paginas.html?v=perfil&u=${encodeURIComponent(info.username)}" class="dcg-hc-btn dark">👤 Ver Perfil</a>
        ${pmBtnHtml}
      </div>
    `;
    positionCard(anchor);
  }

  document.addEventListener('mouseover', (e) => {
    const anchor = e.target.closest('a');
    const nick = extractUsername(anchor);
    if (!nick) return;

    clearTimeout(hideTimer);
    if (activeNick === nick.toLowerCase() && cardEl && cardEl.classList.contains('open')) return;

    clearTimeout(showTimer);
    showTimer = setTimeout(() => renderCard(anchor, nick), 280);
  });

  document.addEventListener('mouseout', (e) => {
    const anchor = e.target.closest('a');
    if (extractUsername(anchor)) {
      scheduleHide();
    }
  });
})();

/* =========================================================
   MINI-AVATAR EN MENCIONES @USUARIO Y AUTOCOMPLETADO AL TECLA @
   ========================================================= */
(function initMentionsSystem() {
  let membersList = null;
  let loadingPromise = null;
  let popupEl = null;
  let activeTextarea = null;
  let mentionStartIdx = -1;
  let selectedIdx = 0;
  let currentMatches = [];

  async function loadMembers() {
    if (membersList) return membersList;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      try {
        const { data } = await DCG.sb
          .from('profiles')
          .select('username, avatar_url, role')
          .order('username', { ascending: true })
          .limit(500);
        membersList = (data || []).filter(m => m.username);
      } catch (e) {
        membersList = [];
      }
      return membersList;
    })();
    return loadingPromise;
  }

  // 1. Inyectar mini-avatar a la izquierda de cada @nick renderizado en la página
  async function decorateMentions(root = document.body) {
    const candidates = root.querySelectorAll('.dcg-comment-body, .dcg-chat-msg, .dcg-quote-box');
    if (!candidates.length) return;

    const list = await loadMembers();
    if (!list.length) return;

    const mapByNick = {};
    list.forEach(m => { mapByNick[m.username.toLowerCase()] = m; });

    candidates.forEach(box => {
      box.querySelectorAll('a, span, strong').forEach(el => {
        if (el.dataset.dcgAvDone === '1') return;
        const txt = (el.textContent || '').trim();
        if (!/^@[a-zA-Z0-9_.-]{2,30}$/.test(txt)) return;
        const nick = txt.slice(1);
        const prof = mapByNick[nick.toLowerCase()];
        if (!prof) return;

        el.dataset.dcgAvDone = '1';
        const avNode = prof.avatar_url
          ? `<img src="${DCG.esc(prof.avatar_url)}" class="dcg-mention-av" alt="">`
          : `<span class="dcg-mention-av-ini">${DCG.esc(prof.username.charAt(0).toUpperCase())}</span>`;

        el.insertAdjacentHTML('beforebegin', avNode);
      });
    });
  }

  // Observar cambios en el DOM para decorar comentarios recién cargados o publicados
  const obs = new MutationObserver(() => decorateMentions(document.body));
  if (document.body) {
    obs.observe(document.body, { childList: true, subtree: true });
    decorateMentions(document.body);
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      obs.observe(document.body, { childList: true, subtree: true });
      decorateMentions(document.body);
    });
  }

  // 2. Desplegable de autocompletado al escribir @ en un textarea o input
  function ensurePopup() {
    if (popupEl) return popupEl;
    popupEl = document.createElement('div');
    popupEl.id = 'dcg-mention-popup';
    popupEl.className = 'dcg-mention-popup';
    document.body.appendChild(popupEl);
    return popupEl;
  }

  function closePopup() {
    if (popupEl) popupEl.classList.remove('open');
    activeTextarea = null;
    mentionStartIdx = -1;
    currentMatches = [];
  }

  function insertMention(username) {
    if (!activeTextarea || mentionStartIdx < 0) return;
    const val = activeTextarea.value;
    const cursor = activeTextarea.selectionStart;
    const before = val.slice(0, mentionStartIdx);
    const after = val.slice(cursor);
    const inserted = '@' + username + ' ';
    activeTextarea.value = before + inserted + after;
    const newPos = before.length + inserted.length;
    activeTextarea.focus();
    activeTextarea.setSelectionRange(newPos, newPos);
    closePopup();
  }

  function renderPopup() {
    const el = ensurePopup();
    if (!currentMatches.length || !activeTextarea) {
      closePopup();
      return;
    }

    el.innerHTML = currentMatches.map((m, idx) => {
      const av = m.avatar_url
        ? `<img src="${DCG.esc(m.avatar_url)}" class="dcg-mp-av" alt="">`
        : `<span class="dcg-mp-av-ini">${DCG.esc(m.username.charAt(0).toUpperCase())}</span>`;
      const roleTag = m.role === 'admin'
        ? '<span style="font-size:9px;background:#dc2626;color:#fff;padding:1px 4px;border-radius:3px;font-weight:800;">ADMIN</span>'
        : (m.role === 'mod'
          ? '<span style="font-size:9px;background:#1e3a8a;color:#fff;padding:1px 4px;border-radius:3px;font-weight:800;">MOD</span>'
          : (m.role === 'colaborador'
            ? '<span style="font-size:9px;background:#047857;color:#fff;padding:1px 4px;border-radius:3px;font-weight:800;">COLAB</span>'
            : ''));
      return `
        <div class="dcg-mp-item ${idx === selectedIdx ? 'active' : ''}" data-nick="${DCG.esc(m.username)}">
          ${av}
          <span class="dcg-mp-name notranslate">${DCG.esc(m.username)}</span>
          ${roleTag}
        </div>
      `;
    }).join('');

    el.querySelectorAll('.dcg-mp-item').forEach(item => {
      item.onmousedown = (e) => {
        e.preventDefault();
        insertMention(item.dataset.nick);
      };
    });

    const rect = activeTextarea.getBoundingClientRect();
    el.style.left = Math.min(rect.left, window.innerWidth - 230) + 'px';
    const topAbove = rect.top - Math.min(210, currentMatches.length * 36 + 10);
    el.style.top = (topAbove > 10 ? topAbove : rect.bottom + 4) + 'px';
    el.classList.add('open');
  }

  document.addEventListener('input', async (e) => {
    const target = e.target;
    if (!target || (target.tagName !== 'TEXTAREA' && target.id !== 'dcg-chat-input')) return;

    const cursor = target.selectionStart;
    const textBefore = target.value.slice(0, cursor);
    const match = textBefore.match(/(^|\s)@([a-zA-Z0-9_.-]{0,25})$/);

    if (!match) {
      closePopup();
      return;
    }

    const query = match[2].toLowerCase();
    activeTextarea = target;
    mentionStartIdx = cursor - match[2].length - 1;

    const list = await loadMembers();
    currentMatches = list
      .filter(m => m.username.toLowerCase().includes(query))
      .slice(0, 7);
    selectedIdx = 0;
    renderPopup();
  });

  document.addEventListener('keydown', (e) => {
    if (!popupEl || !popupEl.classList.contains('open') || !currentMatches.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIdx = (selectedIdx + 1) % currentMatches.length;
      renderPopup();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIdx = (selectedIdx - 1 + currentMatches.length) % currentMatches.length;
      renderPopup();
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      insertMention(currentMatches[selectedIdx].username);
    } else if (e.key === 'Escape') {
      closePopup();
    }
  });

  document.addEventListener('click', (e) => {
    if (popupEl && !popupEl.contains(e.target) && e.target !== activeTextarea) {
      closePopup();
    }
  });
})();
