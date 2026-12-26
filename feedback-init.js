// Mounts the CloudLink feedback panel from feedback-config.js (does nothing while the endpoint is empty).
// The widget's own floating tab is never shown: it would sit over the canvas and its controls.
// Instead a "Feedback" entry lives in the page's header: #feedbackBtn where a page has one (Play),
// otherwise a link-styled button added to the end of the header's page links (.pages).
// The panel is restyled with this app's tokens (style.css :root) and opens just under the header.
(function () {
  var cfg = window.GR_FEEDBACK;
  var fb = window.CortexFeedback;
  if (!cfg || !cfg.endpoint || !fb || !fb.mount) return;
  var inst = fb.mount({ endpoint: cfg.endpoint, app: cfg.app, version: cfg.version, accent: '#ffb547' });
  if (!inst) return;
  inst.parts.tab.style.display = 'none';

  // the app's look, read from its CSS variables so a theme change follows
  var cs = getComputedStyle(document.documentElement);
  function v(name, dflt) { return (cs.getPropertyValue(name) || '').trim() || dflt; }
  var css = [
    '*{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
    '.panel{top:var(--fb-top,64px);bottom:auto;right:12px;background:' + v('--card', '#0d1018') + ';color:' + v('--ink', '#e6e9f2') +
      ';border:1px solid ' + v('--line', '#1f2533') + ';border-radius:' + v('--radius', '14px') + ';box-shadow:0 10px 30px rgba(0,0,0,.55);font-size:14px}',
    'select,textarea{background:#151a26;color:' + v('--ink', '#e6e9f2') + ';border:1px solid ' + v('--line', '#1f2533') + ';border-radius:8px}',
    'select:hover,textarea:hover{border-color:#3a4560}',
    'select:focus,textarea:focus,button:focus-visible{outline:2px solid ' + v('--accent', '#ffb547') + ';outline-offset:1px}',
    '.fine{color:' + v('--dim', '#8d95a8') + '}',
    '.msg{color:#ff8a80}',
    '.send{background:' + v('--accent', '#ffb547') + ';color:#1a1206;border-radius:8px;min-height:34px}',
    // phones: anchor left (some top bars overflow the screen width, so right-anchoring can push it off-screen)
    '@media (max-width:600px){.panel{left:12px;right:auto;width:min(340px,calc(100vw - 24px))}}',
    '.x{color:' + v('--dim', '#8d95a8') + '}.x:hover{color:' + v('--ink', '#e6e9f2') + '}',
  ].join('\n');
  var root = inst.host.shadowRoot;
  try {
    var sheet = new CSSStyleSheet(); sheet.replaceSync(css);
    root.adoptedStyleSheets = root.adoptedStyleSheets.concat([sheet]);
  } catch (e) { var st = document.createElement('style'); st.textContent = css; root.appendChild(st); }

  var btn = document.getElementById('feedbackBtn');
  var iconRow = !btn && document.querySelector('header .icon-btn');
  if (iconRow) {
    // top bars with icon buttons (Many bodies) hide their page links on phones: sit with the icons
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn';
    btn.id = 'feedbackBtn';
    btn.title = 'Send feedback';
    btn.setAttribute('aria-label', 'Send feedback');
    btn.textContent = '✉';
    iconRow.parentNode.insertBefore(btn, iconRow);
  }
  if (!btn) {
    var nav = document.querySelector('header .pages') || document.querySelector('.pages');
    if (!nav) return; // no header slot: no feedback entry rather than one over the content
    btn = document.createElement('a');
    btn.href = '#feedback';
    btn.id = 'feedbackBtn';
    btn.textContent = 'Feedback';
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-haspopup', 'dialog');
    nav.appendChild(btn);
  }
  btn.hidden = false;
  var header = btn.closest('header');
  btn.addEventListener('click', function (e) {
    e.preventDefault();
    if (!inst.parts.panel.hidden) { inst.close(); return; }
    var top = header ? Math.max(8, header.getBoundingClientRect().bottom + 6) : 64;
    inst.host.style.setProperty('--fb-top', top + 'px');
    inst.open();
  });
})();
