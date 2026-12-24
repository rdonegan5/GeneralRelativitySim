// CloudLink feedback tab: the ONE place to configure it.
// Paste the "Feedback address" from Cortex → Settings → CloudLink here once CloudLink is deployed.
// While it is empty the tab is not shown at all.
window.GR_FEEDBACK = {
  endpoint: '', // e.g. 'https://cortex-cloudlink.<name>.workers.dev/api/feedback/<key>'
  app: 'general-relativity-simulator',
  version: '0.2.0', // keep in step with package.json
};
