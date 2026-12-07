'use strict';
// Accueil et page « introuvable » : heure de la prochaine création possible en heure locale, bouton de langue,
// réglages du jeu choisi (les autres sont cachés), cases Limiter et Réserve, aide qui suit les réglages.
document.querySelectorAll('time[data-heure]').forEach(function (t) {
  var d = new Date(Number(t.dataset.heure) * 1000);
  t.textContent = d.toLocaleTimeString(document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR',
    { hour: '2-digit', minute: '2-digit' });
});
document.querySelectorAll('.langue[data-langue]').forEach(function (b) {
  b.addEventListener('click', function () {
    document.cookie = 'cartes_lang=' + b.dataset.langue + '; path=/; max-age=31536000; SameSite=Lax';
    location.replace(location.pathname + location.search);
  });
});
(function () {
  var form = document.querySelector('form.creation');
  if (!form) return;
  var reglages = form.querySelectorAll('.reglages');
  // réglages du jeu coché seulement ; les champs cachés sont désactivés (ils ne sont pas envoyés ni vérifiés)
  function montrer() {
    var coche = form.querySelector('input[name=carte]:checked');
    var jeu = coche ? coche.dataset.jeu : '';
    reglages.forEach(function (f) {
      var oui = f.dataset.jeu === jeu;
      f.hidden = !oui;
      f.disabled = !oui;
    });
    form.classList.add('un-jeu');
  }
  form.querySelectorAll('input[name=carte]').forEach(function (r) { r.addEventListener('change', montrer); });
  montrer();
})();
(function () {
  // cases Limiter et Réserve : montrent ou cachent leurs champs (champs cachés désactivés : pas envoyés) ; l'aide
  // suit les cases et les champs
  document.querySelectorAll('.reglages').forEach(function (f) {
    var aide = f.querySelector('.aide-limite');
    var caseLimiter = f.querySelector('input[type=checkbox][name$="limiter"]');
    var caseReserve = f.querySelector('input[name$="reserve"]');
    var blocLimite = f.querySelector('.reglages-limite');
    var blocReserve = f.querySelector('.reglages-reserve');
    if (!aide || !caseLimiter || !caseReserve || !blocLimite || !blocReserve) return;
    var champ = function (n) { return f.querySelector('input[name$="' + n + '"]'); };
    function montrerBloc(bloc, oui) {
      bloc.hidden = !oui;
      bloc.querySelectorAll('input').forEach(function (i) { i.disabled = !oui; });
    }
    function rendre() {
      var limiter = caseLimiter.checked, reserve = limiter && caseReserve.checked;
      montrerBloc(blocLimite, limiter);
      if (limiter) montrerBloc(blocReserve, reserve);
      var v = function (n) { var x = parseInt(champ(n).value, 10); return isNaN(x) || x < 0 ? 0 : x; };
      var jour = v('limite'), nuit = v('nuit'), plafond = Math.max(v('plafond'), jour);
      aide.textContent = !limiter || jour === 0 ? aide.dataset.sans : !reserve ? aide.dataset.heure
        : aide.dataset.reserve.replace(/\{jour\}/g, jour).replace(/\{nuit\}/g, nuit).replace(/\{plafond\}/g, plafond);
    }
    ['limite', 'nuit', 'plafond'].forEach(function (n) { champ(n).addEventListener('input', rendre); });
    caseLimiter.addEventListener('change', rendre);
    caseReserve.addEventListener('change', rendre);
    rendre();
  });
})();
(function () {
  // ouverture programmée : case « Ouvrir plus tard » de l'accueil (montre la date, proposée à l'heure pleine qui
  // suit) ; sur tout formulaire, la date saisie (heure de l'appareil) part aussi en secondes unix (ouverture_ts), que
  // le serveur préfère à la date seule (qu'il lit en heure de Paris).
  var deux = function (n) { return (n < 10 ? '0' : '') + n; };
  var local = function (d) {
    return d.getFullYear() + '-' + deux(d.getMonth() + 1) + '-' + deux(d.getDate()) + 'T' + deux(d.getHours()) + ':' +
      deux(d.getMinutes());
  };
  document.querySelectorAll('input[type=datetime-local][name=ouverture]').forEach(function (champ) {
    var form = champ.form, ts = form.querySelector('input[name=ouverture_ts]');
    if (champ.dataset.ts) champ.value = local(new Date(Number(champ.dataset.ts) * 1000));   // page d'organisateur
    champ.min = local(new Date());
    form.addEventListener('submit', function () {
      if (!ts || ts.disabled) return;
      var d = new Date(champ.value);   // « AAAA-MM-JJTHH:MM » : heure locale
      ts.value = isNaN(d.getTime()) ? '' : String(Math.floor(d.getTime() / 1000));
    });
    var caseTard = form.querySelector('input[name=ouvrir_plus_tard]');
    var bloc = form.querySelector('.reglages-ouverture');
    if (!caseTard || !bloc) return;
    function rendre() {
      var oui = caseTard.checked;
      bloc.hidden = !oui;
      champ.disabled = !oui;
      if (ts) ts.disabled = !oui;
      if (oui && !champ.value) {
        var d = new Date();
        d.setHours(d.getHours() + 1, 0, 0, 0);
        champ.value = local(d);
      }
    }
    caseTard.addEventListener('change', rendre);
    rendre();
  });
})();
