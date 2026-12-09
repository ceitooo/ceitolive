// CeitoLive, el que mira. Anda igual dentro de CeitoTweaks y en cualquier
// navegador (la misma página se sube a GitHub Pages): el código llega en el
// link (#CODIGO) o se escribe a mano.
(function () {
  const { ICE, prefijo, ajustarSdp } = window.clComun;
  const $ = (id) => document.getElementById(id);
  const msg = (t) => { $('msg').textContent = t || ''; };
  let peer = null;
  let calidad = '';
  let antes = null;

  const MENSAJES = {
    esperando: 'Esperando que tu amigo te acepte…',
    rechazado: 'Tu amigo no aceptó la entrada.',
    lleno: 'La transmisión está llena (máximo 8).',
    echado: 'Tu amigo te sacó de la transmisión.',
    fallo: 'No se pudo conectar directo con tu amigo. Puede ser el internet de alguno de los dos (CGNAT o datos del celu). Activar IPv6 en el router suele arreglarlo.'
  };

  function volver(t) {
    if (peer) peer.destroy();
    peer = null;
    $('video').srcObject = null;
    $('video').hidden = true;
    $('barra').hidden = true;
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
    peer = new Peer({ config: { iceServers: ICE }, debug: 0 });
    peer.on('open', () => {
      const conn = peer.connect(prefijo + codigo, { reliable: true });
      conn.on('open', () => conn.send({ t: 'hola', nombre }));
      conn.on('data', (m) => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'calidad') calidad = m.texto;
        else if (m.t === 'ok') msg('Aceptado. Arrancando el video…');
        else if (MENSAJES[m.t]) { if (m.t === 'esperando') msg(MENSAJES[m.t]); else volver(MENSAJES[m.t]); }
      });
      conn.on('close', () => { if (peer) volver('La transmisión terminó.'); });
    });
    peer.on('call', (call) => {
      call.answer(undefined, { sdpTransform: (sdp) => ajustarSdp(sdp) });
      call.on('stream', (s) => {
        // Lo menos de demora posible entre la PC del amigo y esta pantalla.
        for (const r of call.peerConnection.getReceivers()) { try { r.jitterBufferTarget = 0; } catch { /* nada */ } }
        const v = $('video');
        v.srcObject = s;
        v.hidden = false;
        $('barra').hidden = false;
        $('entrar').hidden = true;
        $('sonido').hidden = !s.getAudioTracks().length;
        v.play().catch(() => {});
      });
      call.peerConnection.addEventListener('connectionstatechange', () => {
        if (call.peerConnection.connectionState === 'failed') volver(MENSAJES.fallo);
      });
    });
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') volver('No hay ninguna transmisión con ese código. Fijate que esté bien escrito.');
      else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') volver('No hay conexión con el servidor de encuentro. Probá de nuevo en un rato.');
    });
  }

  // Lo que ve el espectador: resolución, fps, demora y códec.
  setInterval(async () => {
    const v = $('video');
    if (!peer || v.hidden) return;
    const conn = Object.values(peer.connections).flat().find((c) => c.type === 'media');
    if (!conn || !conn.peerConnection) return;
    let entra, codec;
    const stats = await conn.peerConnection.getStats();
    stats.forEach((s) => { if (s.type === 'inbound-rtp' && s.kind === 'video') entra = s; });
    if (!entra) return;
    stats.forEach((s) => { if (s.id === entra.codecId) codec = s.mimeType.split('/')[1]; });
    const demora = entra.jitterBufferEmittedCount ? Math.round(entra.jitterBufferDelay / entra.jitterBufferEmittedCount * 1000) : 0;
    const mbps = antes ? ((entra.bytesReceived - antes.b) * 8 / ((entra.timestamp - antes.t) / 1000) / 1e6) : 0;
    antes = { b: entra.bytesReceived, t: entra.timestamp };
    $('info').textContent = `${entra.frameWidth || 0}×${entra.frameHeight || 0} · ${Math.round(entra.framesPerSecond || 0)} fps · ${mbps.toFixed(1)} Mbps · ${codec || ''} · demora ${demora} ms${calidad ? ' · máx ' + calidad : ''}`;
  }, 1000);

  // La barra de arriba se esconde sola si no se mueve el mouse.
  let quieto;
  document.addEventListener('mousemove', () => {
    document.body.classList.remove('quieto');
    clearTimeout(quieto);
    quieto = setTimeout(() => document.body.classList.add('quieto'), 2500);
  });

  $('ver').addEventListener('click', ver);
  $('codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') ver(); });
  $('nombre').addEventListener('keydown', (e) => { if (e.key === 'Enter') ver(); });
  $('sonido').addEventListener('click', () => {
    const v = $('video');
    v.muted = !v.muted;
    $('sonido').textContent = v.muted ? 'Activar sonido' : 'Silenciar';
  });
  $('completa').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
  $('video').addEventListener('dblclick', () => $('completa').click());
  $('salir').addEventListener('click', () => volver(''));

  try { $('nombre').value = localStorage.getItem('ceitolive-nombre') || ''; } catch { /* nada */ }
  const delLink = (location.hash || '').replace('#', '').trim();
  if (delLink) { $('codigo').value = delLink.slice(0, 6); if ($('nombre').value) ver(); else $('nombre').focus(); }
  else $('codigo').focus();
})();
