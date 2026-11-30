# PartsHub installable mobile app (draft)

This branch contains the PWA manifest, SVG icon, service worker, and install banner script. **The main index.html is not yet wired to them**; it is a large generated HTML file and needs careful integration and regression testing.

Add inside `<head>`:

```html
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/svg+xml" href="/partshub-icon.svg">
<meta name="theme-color" content="#101820">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="PartsHub">
```

Add before closing `</body>`:

```html
<script src="/pwa-install.js" defer></script>
```

Test Android Chrome installation, iOS Safari Add to Home Screen, offline fallback, and ensure `/api/` requests are never cached. Privacy wording must be checked against actual backend logging and any future analytics before deployment.
