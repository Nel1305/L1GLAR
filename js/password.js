/* Mot de passe : règles, barre de sécurité et double saisie. Les mêmes règles sont revérifiées par le serveur. */
(function () {
  const rules = min => [
    [`Au moins ${min} caractères`, p => p.length >= min],
    ['Une lettre majuscule', p => /\p{Lu}/u.test(p)],
    ['Une lettre minuscule', p => /\p{Ll}/u.test(p)],
    ['Un chiffre', p => /\d/.test(p)],
    ['Un symbole (! ? @ # …)', p => /[^\p{L}\d\s]/u.test(p)]
  ];

  // Message d'erreur, ou '' si tout est bon. confirm : undefined quand il n'y a pas de 2e champ.
  function error(pass, confirm, min = 8) {
    const miss = rules(min).find(([, ok]) => !ok(pass));
    if (miss) return 'Il manque : ' + miss[0].toLowerCase() + '.';
    if (confirm !== undefined && pass !== confirm) return 'Les deux mots de passe ne sont pas identiques.';
    return '';
  }

  function attach(id, confirmId, min = 8) {
    const input = document.getElementById(id);
    if (!input) return;
    const box = document.createElement('div');
    box.className = 'pw-meter'; box.hidden = true;
    box.innerHTML = '<div class="pw-bar"><i></i></div><div class="pw-level" aria-live="polite"></div><ul></ul>';
    input.after(box);
    const list = rules(min);
    box.querySelector('ul').innerHTML = list.map(([t]) => `<li>${t}</li>`).join('');

    const again = confirmId && document.getElementById(confirmId);
    let match = null;
    if (again) { match = document.createElement('div'); match.className = 'pw-match'; match.setAttribute('aria-live', 'polite'); again.after(match); }

    const update = () => {
      const p = input.value;
      box.hidden = !p;
      let n = 0;
      box.querySelectorAll('li').forEach((li, i) => { const ok = list[i][1](p); li.classList.toggle('ok', ok); n += ok; });
      const level = n < 3 ? ['Faible', 'low'] : n < 5 ? ['Moyen', 'mid'] : p.length < min + 4 ? ['Bon', 'good'] : ['Très bon', 'good'];
      box.dataset.level = level[1];
      box.querySelector('.pw-bar i').style.width = (n * 20) + '%';
      box.querySelector('.pw-level').textContent = 'Sécurité : ' + level[0];
      if (match) {
        const same = p === again.value;
        match.textContent = !again.value ? '' : same ? '✓ Les mots de passe sont identiques' : '✕ Les mots de passe sont différents';
        match.classList.toggle('ok', same);
      }
    };
    input.addEventListener('input', update);
    if (again) again.addEventListener('input', update);
  }

  // Après enregistrement : vide les champs et remet la barre à zéro
  function clear(...ids) {
    ids.forEach(id => { const el = document.getElementById(id); if (el) { el.value = ''; el.dispatchEvent(new Event('input')); } });
  }

  window.NMPassword = { error, attach, clear };
})();
