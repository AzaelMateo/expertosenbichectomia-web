// Simulador de bichectomía · etapa 1: todo ocurre en el navegador del paciente.
// MediaPipe Face Mesh ubica 468 puntos del rostro; con ellos se adelgaza suavemente
// la zona de las mejillas (entre pómulo y mandíbula) con una deformación local.
(function () {
  const WA = "https://wa.me/525547831504?text=" + encodeURIComponent("Hola, probé el simulador de la página y quiero agendar mi valoración para bichectomía.");
  const MAX = 900;                      // lado máximo de trabajo (rendimiento en celulares)
  // Contorno inferior de la mejilla: lado izquierdo y derecho de la imagen
  const PUNTOS = { izq: [93, 132, 58, 172], der: [323, 361, 288, 397] };
  let malla = null, listo = null;

  function cargarModelo() {
    if (listo) return listo;
    listo = new Promise((ok, mal) => {
      try {
        malla = new FaceMesh({ locateFile: (f) => "https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4.1633559619/" + f });
        malla.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
        malla.initialize().then(ok, mal);
      } catch (e) { mal(e); }
    });
    return listo;
  }

  function detectar(canvas) {
    return new Promise((ok) => {
      malla.onResults((r) => ok(r.multiFaceLandmarks && r.multiFaceLandmarks[0] ? r.multiFaceLandmarks[0] : null));
      malla.send({ image: canvas });
    });
  }

  function aCanvas(img) {
    const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  // Deformación hacia adentro (mapeo inverso): cada píxel destino toma su color de un
  // punto un poco más hacia afuera, así el contorno de la mejilla se recorre hacia el centro.
  function adelgazar(src, lm, intensidad) {
    const W = src.width, H = src.height;
    const P = (i) => ({ x: lm[i].x * W, y: lm[i].y * H });
    const a = P(234), b = P(454);                         // extremos del rostro
    const ancho = Math.hypot(b.x - a.x, b.y - a.y);
    if (ancho < 40) return null;
    const centro = P(1); centro.y = (centro.y + P(152).y) / 2; // entre nariz y mentón
    const R = 0.2 * ancho, R2 = R * R;
    const fuerza = intensidad * ancho;
    const campos = [];
    for (const lado of ["izq", "der"]) {
      PUNTOS[lado].forEach((i, j) => {
        const p = P(i);
        let vx = p.x - centro.x, vy = p.y - centro.y; const n = Math.hypot(vx, vy) || 1;
        const peso = [0.55, 1, 1, 0.6][j];                // más efecto a media mejilla
        vx = vx / n * fuerza * peso; vy = vy / n * fuerza * peso * 0.35; // sobre todo horizontal
        campos.push({ x: p.x - vx, y: p.y - vy, vx, vy });  // centro ya desplazado (destino)
      });
    }
    const ctxS = src.getContext("2d"), dS = ctxS.getImageData(0, 0, W, H).data;
    const out = document.createElement("canvas"); out.width = W; out.height = H;
    const ctxO = out.getContext("2d"), img = ctxO.createImageData(W, H), dO = img.data;
    dO.set(dS);
    // solo recorremos la caja que puede cambiar
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (const c of campos) { x0 = Math.min(x0, c.x - R); x1 = Math.max(x1, c.x + R); y0 = Math.min(y0, c.y - R); y1 = Math.max(y1, c.y + R); }
    x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(W - 1, Math.ceil(x1)); y1 = Math.min(H - 1, Math.ceil(y1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let dx = 0, dy = 0;
        for (const c of campos) {
          const ex = x - c.x, ey = y - c.y, d2 = ex * ex + ey * ey;
          if (d2 < R2) { const g = 1 - d2 / R2, w = g * g; dx += c.vx * w; dy += c.vy * w; }
        }
        if (dx === 0 && dy === 0) continue;
        const sx = Math.min(W - 1.001, Math.max(0, x + dx)), sy = Math.min(H - 1.001, Math.max(0, y + dy));
        const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy;
        const i00 = (iy * W + ix) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4, o = (y * W + x) * 4;
        for (let k = 0; k < 3; k++) {
          dO[o + k] = (dS[i00 + k] * (1 - fx) + dS[i10 + k] * fx) * (1 - fy) + (dS[i01 + k] * (1 - fx) + dS[i11 + k] * fx) * fy;
        }
      }
    }
    ctxO.putImageData(img, 0, 0);
    // sombra muy tenue bajo el pómulo para sugerir el contorno
    ctxO.save(); ctxO.globalCompositeOperation = "multiply";
    for (const [pom, boca] of [[50, 61], [280, 291]]) {
      const p = P(pom), q = P(boca), cx = (p.x * 0.55 + q.x * 0.45), cy = (p.y * 0.5 + q.y * 0.5);
      const gr = ctxO.createRadialGradient(cx, cy, 0, cx, cy, 0.13 * ancho);
      gr.addColorStop(0, `rgba(120,80,70,${0.10 * intensidad / 0.04})`); gr.addColorStop(1, "rgba(120,80,70,0)");
      ctxO.fillStyle = gr; ctxO.beginPath(); ctxO.ellipse(cx, cy, 0.13 * ancho, 0.09 * ancho, 0, 0, 7); ctxO.fill();
    }
    ctxO.restore();
    return out;
  }

  // ---------- interfaz ----------
  const $ = (s, r = document) => r.querySelector(s);
  function leerArchivo(file) {
    return new Promise((ok, mal) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => ok(im); im.onerror = mal; im.src = url;
    });
  }

  function comparador(antes, despues) {
    const caja = document.createElement("div"); caja.className = "cmp";
    caja.style.aspectRatio = antes.width + "/" + antes.height;
    antes.className = "cmp-img"; despues.className = "cmp-img cmp-desp";
    const barra = document.createElement("div"); barra.className = "cmp-barra";
    const r = document.createElement("input"); r.type = "range"; r.min = 0; r.max = 100; r.value = 50; r.className = "cmp-rango"; r.setAttribute("aria-label", "Deslizar entre antes y después");
    const et1 = document.createElement("span"); et1.className = "cmp-et izq"; et1.textContent = "Antes";
    const et2 = document.createElement("span"); et2.className = "cmp-et der"; et2.textContent = "Después (simulación)";
    const pon = () => { despues.style.clipPath = `inset(0 0 0 ${r.value}%)`; barra.style.left = r.value + "%"; };
    r.addEventListener("input", pon); pon();
    caja.append(antes, despues, barra, et1, et2, r);
    return caja;
  }

  async function simular() {
    const f1 = $("#sim-frontal").files[0], f2 = $("#sim-costado").files[0];
    const estado = $("#sim-estado"), res = $("#sim-resultados");
    if (!f1) { estado.textContent = "Sube al menos tu foto de frente."; return; }
    res.innerHTML = ""; $("#sim-cta").hidden = true;
    estado.textContent = "Preparando el análisis facial…";
    try { await cargarModelo(); } catch (e) { estado.textContent = "No pudimos cargar el simulador en este navegador. Intenta con Chrome o Safari actualizados."; return; }
    const intensidad = Number($("#sim-int").value) / 1000;
    let alguno = false;
    for (const [f, nombre] of [[f1, "De frente"], [f2, "De costado"]]) {
      if (!f) continue;
      estado.textContent = `Analizando foto ${nombre.toLowerCase()}…`;
      const im = await leerArchivo(f), base = aCanvas(im), lm = await detectar(base);
      const bloque = document.createElement("figure"); bloque.className = "sim-bloque";
      const cap = document.createElement("figcaption"); cap.textContent = nombre;
      if (!lm) { cap.textContent += ": no detectamos el rostro. Prueba con una foto más cercana, bien iluminada o girada a 3/4."; bloque.append(cap); res.append(bloque); continue; }
      const sal = adelgazar(base, lm, intensidad);
      if (!sal) { cap.textContent += ": el rostro se ve muy pequeño; acércate más a la cámara."; bloque.append(cap); res.append(bloque); continue; }
      bloque.append(comparador(base, sal), cap); res.append(bloque); alguno = true;
    }
    estado.textContent = alguno ? "Desliza la barra para comparar." : "";
    if (alguno) { $("#sim-cta").hidden = false; }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const dlg = $("#simulador");
    document.querySelectorAll("[data-abrir-sim]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); dlg.showModal(); cargarModelo().catch(() => {}); }));
    $("#sim-cerrar").addEventListener("click", () => dlg.close());
    $("#sim-ir").addEventListener("click", simular);
    $("#sim-int").addEventListener("change", () => { if ($("#sim-resultados").children.length) simular(); });
    $("#sim-wa").href = WA;
    for (const id of ["sim-frontal", "sim-costado"]) {
      $("#" + id).addEventListener("change", (e) => {
        const n = e.target.files[0]; const et = $(`label[for=${id}] .nombre`);
        et.textContent = n ? n.name : et.dataset.vacio;
      });
    }
  });
  window.__simulador = { adelgazar, aCanvas, cargarModelo, detectar }; // para pruebas
})();
