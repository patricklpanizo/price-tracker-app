/* Shared by everything in My Collection (cigars, whiskies): private photos and
   saving to the private repository. */
"use strict";
window.CollectionKit = function ({ api, ApiError, b64enc, b64dec, norm, store }) {
  const PHOTO_CACHE = "cigar-photos";   // name kept so phones don't download the cigar photos again

  /* ── photos: private, so they are read with the key and kept on this phone ── */
  const urls = new Map();
  function photoUrl(path) {
    if (!urls.has(path)) urls.set(path, (async () => {
      const cache = "caches" in window ? await caches.open(PHOTO_CACHE).catch(() => null) : null;
      const key = `${location.origin}/_cigar/${encodeURIComponent(store.repo)}/${path}`;
      let res = cache && await cache.match(key);
      if (!res) {
        res = await fetch(`https://api.github.com/repos/${store.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, {
          headers: { Authorization: `Bearer ${store.token}`, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" } });
        if (!res.ok) throw new ApiError(res.status, `GitHub answered ${res.status}`);
        if (cache) await cache.put(key, res.clone()).catch(() => {});
      }
      const type = /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : "image/jpeg";
      return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
    })().catch(e => { urls.delete(path); throw e; }));
    return urls.get(path);
  }
  function forgetPhotos() {
    for (const p of urls.values()) p.then(u => URL.revokeObjectURL(u)).catch(() => {});
    urls.clear();
    if ("caches" in window) caches.delete(PHOTO_CACHE).catch(() => {});
  }
  // resized through a canvas, which also drops the location stored inside phone photos
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      return cv.toDataURL("image/jpeg", 0.85).split(",")[1];
    } catch { throw new Error(`“${file.name}” isn't a picture this phone can open`); }
    finally { URL.revokeObjectURL(url); }
  }
  async function savePhotos(id, files, message, progress) {
    const added = [];
    for (const [k, file] of [...files].entries()) {
      progress(k + 1, files.length);
      const path = `catalog/photos/${id}-${Date.now().toString(36)}${k}.jpg`;
      await api(`/contents/${path}`, false, "PUT", { message, content: await shrink(file) });
      added.push(path);
    }
    return added;
  }

  /* ── one JSON file holding a list; always edits the newest copy ── */
  function listFile(file, key, onSaved) {
    return async function change(edit, message) {
      for (let attempt = 0; ; attempt++) {
        let sha, json = { version: 1, [key]: [] };
        try { const j = JSON.parse(await api(file, false)); sha = j.sha; json = JSON.parse(b64dec(j.content)); }
        catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
        edit(json[key]);
        try {
          await api(file, false, "PUT", { message, content: b64enc(JSON.stringify(json, null, 2) + "\n"), ...(sha ? { sha } : {}) });
          onSaved(json);
          return;
        } catch (e) {
          if (e instanceof ApiError && (e.status === 409 || e.status === 422) && attempt === 0) continue;  // changed meanwhile
          throw e;
        }
      }
    };
  }
  const slug = (s, fallback) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || fallback;

  return { photoUrl, forgetPhotos, savePhotos, listFile, slug };
};
