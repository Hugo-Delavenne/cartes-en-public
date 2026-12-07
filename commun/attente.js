'use strict';
// Ouverture programmée, page d'organisateur : date d'ouverture (time[data-ouverture], secondes unix) en heure locale.
(function () {
  var en = document.documentElement.lang === 'en';
  document.querySelectorAll('time[data-ouverture]').forEach(function (t) {
    var d = new Date(Number(t.dataset.ouverture) * 1000);
    t.dateTime = d.toISOString();
    t.textContent = d.toLocaleString(en ? 'en-GB' : 'fr-FR', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  });
})();
