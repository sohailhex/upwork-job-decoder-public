'use strict';
// The teacher screen lives in a frame on top of the app and uses the app's own connection.
window.api = window.parent.api;
window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.classList.add('android');
  const b = document.createElement('button');
  b.className = 'xbtn tutor-close';
  b.textContent = '\u00D7';
  b.setAttribute('aria-label', 'Close teacher');
  b.addEventListener('click', () => window.parent.__native.closeTutor());
  document.body.append(b);
});
