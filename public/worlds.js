// NEXUS V2.1 — defer the 3D engine until it can actually be displayed.
(() => {
  const canvas = document.getElementById('worldCanvas');
  const toggle = document.getElementById('motionToggle');
  if (!canvas || !toggle) return;

  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  let enabled = !motionPreference.matches;
  let enginePromise = null;
  let engine = null;
  let frame = 0;
  let lastFrame = 0;
  let observer;

  toggle.checked = enabled;
  canvas.hidden = !enabled;

  function active() {
    return enabled && !document.hidden && !canvas.hidden;
  }

  function schedule() {
    if (!engine || !active() || frame) return;
    frame = requestAnimationFrame(tick);
  }

  // Keep animation frame requests out of the queue when the page is not visible.
  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = 0;
  }

  function tick(time) {
    frame = 0;
    if (!active()) return;
    // Cap animation at 30 FPS; important for mobile CPU and battery usage.
    if (!lastFrame || time - lastFrame >= 1000 / 30) {
      lastFrame = time;
      engine.render(time);
    }
    schedule();
  }

  async function start() {
    if (!active()) return;
    if (engine) {
      schedule();
      return;
    }
    if (enginePromise) return;
    enginePromise = (async () => {
      // Nothing from Three.js is requested while motion is disabled.
      const T = await import('https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js');
      if (!active()) return null;

      const renderer = new T.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: false,
        powerPreference: 'low-power'
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));

      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(55, 1, 0.1, 100);
      camera.position.z = 12;
      scene.add(new T.AmbientLight(0xffffff, 1.4));
      const light = new T.PointLight(0xffffff, 45);
      light.position.set(3, 5, 8);
      scene.add(light);

      const group = new T.Group();
      scene.add(group);
      const colors = {
        original: 0x35dfff, pink: 0xff83c6, star: 0xffca65,
        galaxy: 0x9966ff, moon: 0xbac9df, heaven: 0xffd87a,
        hell: 0xff4218, matrix: 0x39ff78
      };
      let lastTheme = '';
      let objects = [];
      let lastWidth = 0;
      let lastHeight = 0;

      // Every particle of a given theme shares one geometry and material.
      // Replacing the theme disposes them once, not 24 times.
      function build(theme) {
        for (const mesh of objects) group.remove(mesh);
        if (objects.length) {
          objects[0].geometry.dispose();
          objects[0].material.dispose();
        }
        objects = [];
        const color = colors[theme] || colors.original;
        const geometry = theme === 'pink'
          ? new T.OctahedronGeometry(0.5)
          : theme === 'moon' || theme === 'galaxy'
            ? new T.SphereGeometry(0.5, 16, 10)
            : theme === 'heaven'
              ? new T.TorusGeometry(0.5, 0.09, 10, 28)
              : theme === 'hell'
                ? new T.IcosahedronGeometry(0.5, 0)
                : theme === 'matrix'
                  ? new T.BoxGeometry(0.35, 0.8, 0.35)
                  : new T.TorusKnotGeometry(0.38, 0.09, 40, 7);
        const material = new T.MeshStandardMaterial({
          color, metalness: 0.65, roughness: 0.28,
          emissive: color, emissiveIntensity: 0.12
        });
        for (let i = 0; i < 24; i++) {
          const mesh = new T.Mesh(geometry, material);
          const scale = theme === 'pink' || theme === 'moon' || theme === 'galaxy'
            ? (0.35 + (i % 5) * 0.12) / 0.5 : 1;
          mesh.scale.setScalar(scale);
          mesh.position.set(
            (i % 2 ? 1 : -1) * (3.5 + (i % 5) * 0.85),
            Math.sin(i * 2.4) * 5,
            -(i % 6) * 1.4
          );
          mesh.userData.y = mesh.position.y;
          group.add(mesh);
          objects.push(mesh);
        }
      }

      const positions = new Float32Array(900);
      for (let i = 0; i < positions.length; i++) {
        positions[i] = (Math.random() - 0.5) * 38;
      }
      const starsGeometry = new T.BufferGeometry();
      starsGeometry.setAttribute('position', new T.BufferAttribute(positions, 3));
      const stars = new T.Points(
        starsGeometry,
        new T.PointsMaterial({
          color: 0xffffff, size: 0.045,
          transparent: true, opacity: 0.65
        })
      );
      scene.add(stars);

      function resize() {
        const width = Math.max(1, canvas.clientWidth || innerWidth);
        const height = Math.max(1, canvas.clientHeight || innerHeight);
        if (width === lastWidth && height === lastHeight) return;
        lastWidth = width;
        lastHeight = height;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }

      const resizeObserver = typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(resize) : null;
      if (resizeObserver) resizeObserver.observe(canvas);
      else addEventListener('resize', resize);

      resize();

      return {
        render(ms) {
          resize();
          const theme = document.documentElement.dataset.universe || 'original';
          if (theme !== lastTheme) {
            build(theme);
            lastTheme = theme;
          }
          const time = ms * 0.001;
          objects.forEach((mesh, i) => {
            mesh.rotation.x = time * 0.3 + i;
            mesh.rotation.y = time * 0.45 + i;
            mesh.position.y = mesh.userData.y + Math.sin(time + i) * 0.5;
          });
          stars.rotation.z = time * 0.018;
          renderer.render(scene, camera);
        }
      };
    })();

    try {
      const initialized = await enginePromise;
      if (initialized) engine = initialized;
      if (active()) schedule();
    } catch (error) {
      canvas.hidden = true;
      toggle.disabled = true;
      const label = document.getElementById('motionLabel');
      if (label) label.textContent = '3D unavailable — lightweight theme active';
      console.warn('NEXUS 3D unavailable:', error);
    } finally {
      enginePromise = null;
    }
  }

  toggle.addEventListener('change', () => {
    enabled = toggle.checked;
    canvas.hidden = !enabled;
    if (enabled) start();
    else stop();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (enabled) start();
  });

  // Never start Three.js during page parsing; schedule behind visible content.
  if (enabled) {
    if ('requestIdleCallback' in window) {
      requestIdleCallback(() => { if (enabled) start(); }, { timeout: 2500 });
    } else {
      setTimeout(() => { if (enabled) start(); }, 800);
    }
  }
})();
