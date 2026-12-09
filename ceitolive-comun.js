// Lo que comparten el que transmite y los que miran en CeitoLive.
// Las PCs se encuentran con el servidor público y gratis de PeerJS y el video
// va directo de una a la otra: no pasa por Cloudflare, Supabase ni nada pago.
(function () {
  // Escalones de calidad, del mejor al peor. bits = lo que necesita cada espectador.
  const ESCALONES = [
    { alto: 2160, fps: 120, bits: 50e6 },
    { alto: 2160, fps: 60, bits: 32e6 },
    { alto: 1440, fps: 120, bits: 28e6 },
    { alto: 1440, fps: 60, bits: 18e6 },
    { alto: 1080, fps: 60, bits: 10e6 },
    { alto: 720, fps: 60, bits: 5e6 },
    { alto: 720, fps: 30, bits: 2.5e6 }
  ];

  // Ordena los códecs: AV1 primero solo si la placa de video lo codifica (por
  // software la PC no llega y la imagen se cae); si no, H.264, que se codifica
  // con la placa en NVIDIA, AMD e Intel. Al audio le pide estéreo y más calidad.
  function ajustarSdp(sdp, conAV1) {
    return sdp.split(/(?=\r\nm=)/).map((b) => {
      if (/^(\r\n)?m=audio/.test(b)) {
        const pt = (b.match(/a=rtpmap:(\d+) opus\//i) || [])[1];
        if (pt) b = b.replace(new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`), (l, p) => (p.includes('stereo=') ? l : `a=fmtp:${pt} ${p};stereo=1;sprop-stereo=1;maxaveragebitrate=192000`));
        return b;
      }
      if (!/^(\r\n)?m=video/.test(b)) return b;
      const linea = b.match(/m=video [^\r\n]*/)[0];
      const partes = linea.split(' ');
      const pts = partes.slice(3);
      const codec = (pt) => ((b.match(new RegExp(`a=rtpmap:${pt} ([^/]+)/`)) || [])[1] || '').toUpperCase();
      const peso = (pt) => ({ AV1: conAV1 ? 0 : 2, H264: 1, VP9: 3, VP8: 4 }[codec(pt)] ?? 5);
      // El espectador (conAV1 sin definir) no reordena: respeta lo que eligió el que transmite.
      if (conAV1 !== undefined) b = b.replace(linea, partes.slice(0, 3).concat([...pts].sort((a, c) => peso(a) - peso(c))).join(' '));
      for (const pt of pts) {
        if (!/AV1|H264|VP9|VP8/.test(codec(pt))) continue;
        const extra = 'x-google-start-bitrate=8000;x-google-min-bitrate=1500;x-google-max-bitrate=60000';
        const fmtp = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
        if (fmtp.test(b)) b = b.replace(fmtp, (l, p) => (p.includes('x-google-start-bitrate') ? l : `a=fmtp:${pt} ${p};${extra}`));
        else b = b.replace(new RegExp(`(a=rtpmap:${pt} [^\\r\\n]*)`), `$1\r\na=fmtp:${pt} ${extra}`);
      }
      return b;
    }).join('');
  }

  // ¿La placa de video codifica AV1? (powerEfficient = lo hace el hardware)
  async function hayAV1PorHardware() {
    try {
      const r = await navigator.mediaCapabilities.encodingInfo({ type: 'webrtc', video: { contentType: 'video/AV1', width: 1920, height: 1080, bitrate: 10e6, framerate: 60 } });
      return !!(r.supported && r.powerEfficient);
    } catch { return false; }
  }

  window.clComun = Object.freeze({
    hayAV1PorHardware,
    ICE: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] }],
    prefijo: 'ceitolive-',
    LETRAS: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
    MAX_ESPECTADORES: 8, // directos a esta PC
    MAX_TOTAL: 20, // contando los que miran por reenvío de un amigo
    HIJOS_POR_RELEVO: 2,
    REACCIONES: ['👍', '😂', '🔥', '😮', '❤️', '👏'],
    // Página para los que no tienen CeitoTweaks (GitHub Pages, gratis).
    URL_WEB: 'https://ceitooo.github.io/ceitolive/',
    ESCALONES,
    ajustarSdp
  });
})();
