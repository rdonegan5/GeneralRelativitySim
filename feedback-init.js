// Mounts the CloudLink feedback tab from feedback-config.js (does nothing while the endpoint is empty).
// On Play the floating tab would sit over the controls, so it is hidden there and the
// "Feedback" button in the top bar (#feedbackBtn) opens the panel instead.
(function () {
  var cfg = window.GR_FEEDBACK;
  var fb = window.CortexFeedback;
  if (!cfg || !cfg.endpoint || !fb || !fb.mount) return;
  var inst = fb.mount({ endpoint: cfg.endpoint, app: cfg.app, version: cfg.version, accent: '#e0a43a' });
  if (!inst) return;
  var btn = document.getElementById('feedbackBtn');
  if (btn) {
    inst.parts.tab.style.display = 'none';
    btn.hidden = false;
    btn.addEventListener('click', function () { inst.open(); });
  }
})();
