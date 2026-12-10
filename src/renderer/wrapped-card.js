'use strict';
// Carte « Ton année sur Hangar » en 1080 × 1350, rendue dans une fenêtre invisible puis enregistrée en PNG.
// Les données arrivent dans l'adresse (#…) ; le titre de la page passe à « ready » quand les images sont prêtes.
(function () {
  const d = JSON.parse(decodeURIComponent(location.hash.slice(1)) || '{}');
  const $ = (id) => document.getElementById(id);
  const text = (id, s) => { $(id).textContent = s; };
  document.documentElement.lang = d.lang === 'en' ? 'en' : 'fr';
  text('y', String(d.year));
  const t = d.labels || {};
  $('title').append(`${t.title || 'Ton année'} `);
  const em = document.createElement('em'); em.textContent = String(d.year); $('title').append(em);
  text('name', d.name || '');
  text('k', t.top || '');
  (d.top || []).forEach((g, i) => {
    const li = document.createElement('li'); const n = document.createElement('i'); const s = document.createElement('span');
    n.textContent = String(i + 1); s.textContent = g.title; li.append(n, s); $('top').append(li);
  });
  for (const [v, l] of [[d.hours, t.hours], [d.days, t.days], [d.games, t.games], [d.streak, t.streak]]) {
    const box = document.createElement('div'); const b = document.createElement('b'); const s = document.createElement('span');
    b.textContent = String(v); s.textContent = l || ''; box.append(b, s); $('stats').append(box);
  }
  text('pk', t.profile || ''); text('persona', d.persona || '');
  const waits = [document.fonts.ready.catch(() => {})];
  const src = d.top?.[0]?.img;
  // sans image : le titre du jeu de l'année dans la jaquette
  const ph = document.createElement('div'); ph.className = 'ph'; ph.textContent = d.top?.[0]?.title || ''; $('cover').append(ph);
  if (src && /^(https:|libimg:)/.test(src)) {
    const img = new Image(); img.referrerPolicy = 'no-referrer'; img.alt = '';
    waits.push(new Promise((r) => { img.onload = () => { ph.remove(); r(); }; img.onerror = () => { img.remove(); r(); }; }));
    img.src = src; $('cover').append(img);
  }
  Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 5000))]).then(() => { document.title = 'ready'; });
})();
