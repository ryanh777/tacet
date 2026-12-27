// Shows the invite for /join/CODE. Anything that isn't a code gets the home page.
const code = /^\/join\/([a-z0-9]{12})\/?$/i.exec(location.pathname)?.[1].toUpperCase();
if (code) {
  document.getElementById('open').href = `tacet://join/${code}`;
  document.getElementById('code').textContent = code;
  document.getElementById('home').hidden = true;
  document.getElementById('invite').hidden = false;
}
