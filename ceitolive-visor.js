// CeitoLive, el que mira. Anda igual dentro de CeitoTweaks y en cualquier
// navegador, también en el celular (la misma página está en GitHub Pages): el
// código llega en el link (#CODIGO) o se escribe a mano.
// Si el que transmite se lo pide, le reenvía el video a otros amigos (como
// mucho a 2), así entran más sin gastarle más internet al que transmite.
(function () {
  const { ICE, prefijo, ajustarSdp, REACCIONES } = window.clComun;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const msg = (t) => { $('msg').textContent = t || ''; };
  let peer = null;
  let host = null; // conexión de datos con el que transmite
  let hostId = '';
  let relevoId = ''; // amigo que nos reenvía el video (si hay)
  let ticketRelevo = '';
  let recibido = null; // el video que llega, para reenviarlo
  let calidad = '';
  let antes = null;
  const reenvios = new Map(); // id del amigo -> { ticket, call }
  let chatAbierto = false;
  // Para volver a entrar solo si se corta: el que transmite reconoce la ficha
  // y no hace falta que te acepte de nuevo.
  let ficha = '';
  let intentos = 0;
  let mirando = 0;
  const MAX_INTENTOS = 6;

  const MENSAJES = {
    esperando: 'Esperando que tu amigo te acepte…',
    rechazado: 'Tu amigo no aceptó la entrada.',
    lleno: 'La transmisión está llena (máximo 20).',
    echado: 'Tu amigo te sacó de la transmisión.',
    fallo: 'No se pudo conectar directo con tu amigo. Puede ser el internet de alguno de los dos (CGNAT o datos del celu). Activar IPv6 en el router suele arreglarlo.'
  };

  function limpiar() {
    if (peer) peer.destroy();
    peer = null; host = null; relevoId = ''; recibido = null;
    reenvios.clear();
  }

  // Se cortó sin que nadie lo cortara: se reintenta unas veces sin salir de la pantalla.
  function cortado() {
    if (!peer) return;
    if (!ficha || intentos >= MAX_INTENTOS) { volver('Se cortó la conexión con tu amigo.'); return; }
    intentos++;
    limpiar();
    $('reconecta').hidden = false;
    $('reconecta').textContent = `Se cortó la conexión. Reconectando (${intentos}/${MAX_INTENTOS})…`;
    setTimeout(conectar, 1500 + intentos * 1000);
  }

  function volver(t) {
    ficha = ''; intentos = 0;
    $('reconecta').hidden = true;
    if (peer) peer.destroy();
    peer = null; host = null; relevoId = ''; recibido = null;
    reenvios.clear();
    $('video').srcObject = null;
    $('escenario').hidden = true;
    $('entrar').hidden = false;
    $('ver').disabled = false;
    msg(t);
  }

  function ver() {
    const codigo = $('codigo').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (codigo.length !== 6) { msg('El código tiene 6 letras o números.'); return; }
    const nombre = $('nombre').value.trim() || 'Amigo';
    try { localStorage.setItem('ceitolive-nombre', nombre); } catch { /* nada */ }
    $('ver').disabled = true;
    msg('Conectando…');
    hostId = prefijo + codigo;
    conectar();
  }

  function conectar() {
    const nombre = $('nombre').value.trim() || 'Amigo';
    peer = new Peer({ config: { iceServers: ICE }, debug: 0 });
    peer.on('open', () => {
      host = peer.connect(hostId, { reliable: true });
      host.on('open', () => host.send({ t: 'hola', nombre, ficha }));
      host.on('data', delHost);
      host.on('close', cortado);
    });
    // Solo se atiende el video del que transmite o del amigo que nos reenvía.
    peer.on('call', (call) => {
      if (call.peer !== hostId && call.peer !== relevoId) { call.close(); return; }
      call.answer(undefined, { sdpTransform: (sdp) => ajustarSdp(sdp) });
      call.on('stream', (s) => mostrar(s, call));
      call.peerConnection.addEventListener('connectionstatechange', () => {
        if (call.peerConnection.connectionState === 'failed' && call.peer === hostId) { if (ficha && recibido) cortado(); else volver(MENSAJES.fallo); }
      });
    });
    // Amigos que el que transmite nos mandó a atender.
    peer.on('connection', (c) => {
      c.on('data', (m) => {
        const r = reenvios.get(c.peer);
        if (!m || m.t !== 'hola' || !r || m.ticket !== r.ticket || !recibido) return;
        r.call = peer.call(c.peer, recibido, { sdpTransform: (sdp) => ajustarSdp(sdp, false) });
      });
    });
    peer.on('error', (e) => {
      if (ficha) { cortado(); return; }
      if (e.type === 'peer-unavailable' && !recibido) volver('No hay ninguna transmisión con ese código. Fijate que esté bien escrito.');
      else if ((e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') && !recibido) volver('No hay conexión con el servidor de encuentro. Probá de nuevo en un rato.');
    });
  }

  function delHost(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ok') {
      msg('Aceptado. Arrancando el video…');
      ficha = m.ficha || '';
      if (intentos) { intentos = 0; $('reconecta').hidden = true; sistema('Reconectado.'); }
      pedirCalidad();
      host.send({ t: 'reenvio', si: $('reenviar').checked });
      $('pausa').hidden = !m.pausado;
      (m.chat || []).forEach((c) => linea(c.mio ? 'Anfitrión' : c.de, c.texto, c.mio, true));
    } else if (m.t === 'calidad') calidad = m.texto;
    else if (m.t === 'pausa') $('pausa').hidden = !m.si;
    else if (m.t === 'mirando') mirando = Number(m.n) || 0;
    else if (m.t === 'fin') volver('La transmisión terminó.');
    else if (m.t === 'chat') linea(m.de, m.texto, m.anfitrion);
    else if (m.t === 'reac') flotar(m.r, m.de);
    else if (m.t === 'sinLugar') { msg('Hay mucha gente mirando. Te pasamos apenas se libere un lugar…'); }
    else if (m.t === 'relevo') {
      // Nos va a llegar el video desde otro amigo.
      relevoId = m.id; ticketRelevo = m.ticket;
      msg(`Conectando por medio de ${m.nombre}…`);
      const c = peer.connect(relevoId, { reliable: true });
      c.on('open', () => c.send({ t: 'hola', ticket: ticketRelevo }));
    } else if (m.t === 'relevoCaido') { relevoId = ''; sistema('El amigo que te pasaba el video se fue. Reconectando…'); }
    else if (m.t === 'reenviaA') reenvios.set(m.id, { ticket: m.ticket, call: null });
    else if (m.t === 'cortarA') { const r = reenvios.get(m.id); if (r && r.call) r.call.close(); reenvios.delete(m.id); }
    else if (MENSAJES[m.t]) { if (m.t === 'esperando') msg(MENSAJES[m.t]); else volver(MENSAJES[m.t]); }
  }

  function mostrar(s, call) {
    recibido = s;
    antes = null; // la medición de velocidad arranca de cero con cada conexión
    // Lo menos de demora posible entre la PC del amigo y esta pantalla.
    for (const r of call.peerConnection.getReceivers()) { try { r.jitterBufferTarget = 0; } catch { /* nada */ } }
    const v = $('video');
    v.srcObject = s;
    $('escenario').hidden = false;
    $('entrar').hidden = true;
    $('sonido').hidden = !s.getAudioTracks().length;
    v.play().catch(() => {});
    if (host && host.open) host.send({ t: 'viendo' });
    // Si veníamos reenviando, los amigos pasan al video nuevo.
    for (const r of reenvios.values()) if (r.call) for (const sn of r.call.peerConnection.getSenders()) { const tr = s.getTracks().find((t) => t.kind === (sn.track && sn.track.kind)); if (tr) sn.replaceTrack(tr); }
  }

  // ---- chat y reacciones ----
  function linea(de, texto, anfitrion, viejo) {
    const caja = $('chat');
    caja.insertAdjacentHTML('beforeend', `<div class="msj"><b class="${anfitrion ? 'anf' : ''}">${esc(de)}</b> ${esc(texto)}</div>`);
    caja.scrollTop = caja.scrollHeight;
    if (!chatAbierto && !viejo) {
      const a = document.createElement('div');
      a.className = 'chip';
      a.textContent = `${de}: ${texto}`;
      $('avisoChat').appendChild(a);
      setTimeout(() => a.remove(), 6000);
    }
  }
  const sistema = (t) => { $('chat').insertAdjacentHTML('beforeend', `<div class="msj sis">${esc(t)}</div>`); };
  function flotar(r, de) {
    const el = document.createElement('div');
    el.className = 'reac';
    el.innerHTML = `${esc(r)}<small>${esc(de)}</small>`;
    el.style.left = (10 + Math.random() * 75) + '%';
    $('reacciones').appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  function mandarChat() {
    const texto = $('escribir').value.trim().slice(0, 300);
    if (!texto || !host || !host.open) return;
    $('escribir').value = '';
    host.send({ t: 'chat', texto });
  }
  $('reacBarra').innerHTML = REACCIONES.map((r) => `<button data-r="${r}">${r}</button>`).join('');
  $('reacBarra').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && host && host.open) host.send({ t: 'reac', r: b.dataset.r }); });

  // Lo que ve el espectador: resolución, fps, demora y códec.
  setInterval(async () => {
    if (!peer || $('escenario').hidden) return;
    const conn = Object.values(peer.connections).flat().find((c) => c.type === 'media' && (c.peer === hostId || c.peer === relevoId));
    if (!conn || !conn.peerConnection) return;
    let entra, codec;
    const stats = await conn.peerConnection.getStats();
    stats.forEach((s) => { if (s.type === 'inbound-rtp' && s.kind === 'video') entra = s; });
    if (!entra) return;
    stats.forEach((s) => { if (s.id === entra.codecId) codec = s.mimeType.split('/')[1]; });
    const demora = entra.jitterBufferEmittedCount ? Math.round(entra.jitterBufferDelay / entra.jitterBufferEmittedCount * 1000) : 0;
    const mbps = antes ? ((entra.bytesReceived - antes.b) * 8 / ((entra.timestamp - antes.t) / 1000) / 1e6) : 0;
    antes = { b: entra.bytesReceived, t: entra.timestamp };
    const pasando = [...reenvios.values()].filter((r) => r.call).length;
    $('info').textContent = `${entra.frameWidth || 0}×${entra.frameHeight || 0} · ${Math.round(entra.framesPerSecond || 0)} fps · ${mbps.toFixed(1)} Mbps · ${codec || ''} · demora ${demora} ms${relevoId ? ' · vía amigo' : ''}${pasando ? ` · reenviando a ${pasando}` : ''}${mirando ? ` · 👁 ${mirando}` : ''}`;
  }, 1000);

  // La barra de arriba se esconde sola si no se mueve el mouse o no se toca.
  let quieto;
  const despertar = () => {
    document.body.classList.remove('quieto');
    clearTimeout(quieto);
    quieto = setTimeout(() => document.body.classList.add('quieto'), 3000);
  };
  document.addEventListener('mousemove', despertar);
  document.addEventListener('touchstart', despertar, { passive: true });

  $('ver').addEventListener('click', ver);
  $('codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') ver(); });
  $('nombre').addEventListener('keydown', (e) => { if (e.key === 'Enter') ver(); });
  $('sonido').addEventListener('click', () => {
    const v = $('video');
    v.muted = !v.muted;
    $('sonido').textContent = v.muted ? 'Activar sonido' : 'Silenciar';
  });
  $('verChat').addEventListener('click', () => { chatAbierto = !chatAbierto; $('panelChat').hidden = !chatAbierto; $('avisoChat').innerHTML = ''; });
  // Calidad que pide este espectador (para ahorrar datos); el resto no se entera.
  function pedirCalidad() { if (host && host.open) host.send({ t: 'maxAlto', alto: Number($('calidadVer').value) || 0 }); }
  try { $('calidadVer').value = localStorage.getItem('ceitolive-calidad') || '0'; } catch { /* nada */ }
  $('calidadVer').addEventListener('change', () => { try { localStorage.setItem('ceitolive-calidad', $('calidadVer').value); } catch { /* nada */ } pedirCalidad(); });
  $('mandar').addEventListener('click', mandarChat);
  $('escribir').addEventListener('keydown', (e) => { if (e.key === 'Enter') mandarChat(); });
  $('completa').addEventListener('click', () => {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    const pedido = document.documentElement.requestFullscreen ? document.documentElement.requestFullscreen() : null;
    // En el celular, de paso, gira la pantalla a lo ancho.
    if (pedido) pedido.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
    else if ($('video').webkitEnterFullscreen) $('video').webkitEnterFullscreen(); // iPhone
  });
  $('video').addEventListener('dblclick', () => $('completa').click());
  $('salir').addEventListener('click', () => volver(''));
  // Ventana flotante (imagen sobre imagen): seguís viendo mientras usás otra cosa.
  if (!document.pictureInPictureEnabled) $('flotante').hidden = true;
  $('flotante').addEventListener('click', () => (document.pictureInPictureElement ? document.exitPictureInPicture() : $('video').requestPictureInPicture()).catch(() => {}));
  // Captura de lo que se ve, en PNG y en tamaño real.
  $('foto').addEventListener('click', () => {
    const v = $('video');
    if (!v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob((b) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = 'CeitoLive ' + new Date().toLocaleString('es-AR').replace(/[/:]/g, '-').replace(/,/g, '') + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  });

  // En el celular no conviene reenviar (batería y datos).
  if (window.matchMedia('(pointer: coarse)').matches) $('reenviar').checked = false;
  try { $('nombre').value = localStorage.getItem('ceitolive-nombre') || ''; } catch { /* nada */ }
  const delLink = (location.hash || '').replace('#', '').trim();
  if (delLink) { $('codigo').value = delLink.slice(0, 6); if ($('nombre').value) ver(); else $('nombre').focus(); }
  else $('codigo').focus();
})();
